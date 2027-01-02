/**
 * Plays the game with rules that were built to WebAssembly, from C++ or from Rust. Both are called in
 * the same way, and give back the same types as `src/game`. See the README in this folder.
 */
import { createBoard } from '../src/game/board';
import { DIFFICULTIES } from '../src/game/difficulty';
import type { Difficulty } from '../src/game/difficulty';
import type { SearchLimits } from '../src/game/search';
import { BOARD_SHAPES } from '../src/game/shapes';
import type { BoardShape } from '../src/game/shapes';
import type { Feats } from '../src/game/awards';
import type { Tally } from '../src/game/score';
import { POWER_UPS, SPECIAL_KINDS, ZONE_CHOICES, isAimedAtPlayer } from '../src/game/types';
import type {
  Action,
  Board,
  Cell,
  GameState,
  Grid,
  PartyOptions,
  PartyState,
  Position,
  PowerUp,
  ZoneKind,
} from '../src/game/types';

interface Exports {
  memory: WebAssembly.Memory;
  getBuffer(): number;
  start(size: number, shape: number, players: number, first: number): void;
  startParty(seed: number): void;
  play(kind: number, target: number): number;
  playAll(count: number): number;
  readState(size: number, shape: number, players: number): void;
  undo(people: number): number;
  setLuck(seed: number): void;
  chooseAction(level: number): number;
  planAction(effort: number): number;
  chooseMove(): number;
  rateBestMove(turns: number, effort: number): number;
  writeState(): number;
  writeBoard(size: number, shape: number): number;
  writeScores(): number;
  writeLanded(): number;
  getActionCount(): number;
  getWaves(): number;
  getWavesLength(): number;
  startChain(): void;
  startFullChain(size: number, shape: number, extra: number): void;
  playChain(waves: number): number;
}

/** How many numbers fit into the buffer that both sides read and write. */
const BUFFER_SIZE = 4096;

export interface Setup {
  size: number;
  shape: BoardShape;
  players: number;
  first: number;
  party: PartyOptions | null;
}

/** The parts of a game's state that the rules keep, which is all but names and what was played. */
export type Snapshot = Pick<
  GameState,
  'board' | 'currentPlayerId' | 'moverId' | 'winnerId' | 'phase' | 'party'
>;

/** Everything that the rules need to know to go on with a game. */
export type Resumable = Snapshot & Pick<GameState, 'players' | 'moves'>;

/** One wave of a reaction, with cells as numbers: y × size + x. */
export interface FlatWave {
  exploded: number[];
  captured: number;
  destroyed: number[];
}

export interface FlatBoard {
  /** Empty for gaps. */
  neighbors: number[][];
  /** x, y, width and height of everywhere a zone can be. */
  areas: number[][];
}

/** An action as two numbers: what it is, and the cell, player or power-up that it is about. */
export function encodeAction(action: Action, size: number): [kind: number, target: number] {
  if (action === 'skip') return [1, 0];
  if (action === 'handOver') return [2, 0];
  if (action === 'hint') return [3, 0];
  if ('x' in action) return [0, action.y * size + action.x];
  if ('pick' in action) return [4, POWER_UPS.indexOf(action.pick)];
  const kind = 5 + POWER_UPS.indexOf(action.use);
  if (action.use === 'scatter') return [kind, 0];
  return [kind, 'playerId' in action ? action.playerId : action.at.y * size + action.at.x];
}

/** The other way around. */
function decodeAction(kind: number, target: number, size: number): Action {
  if (kind === 1) return 'skip';
  if (kind === 2) return 'handOver';
  if (kind === 3) return 'hint';
  const at = { x: target % size, y: Math.floor(target / size) };
  if (kind === 0) return at;
  if (kind === 4) return { pick: POWER_UPS[target] };
  const use = POWER_UPS[kind - 5];
  if (use === 'scatter') return { use };
  return isAimedAtPlayer(use) ? { use, playerId: target } : { use, at };
}

export class WasmRules {
  private numbers: Int32Array | null = null;
  private setup: Omit<Setup, 'first'> | null = null;
  private grid: Grid | null = null;

  private constructor(private readonly wasm: Exports) {}

  static async load(bytes: BufferSource): Promise<WasmRules> {
    const { instance } = await WebAssembly.instantiate(bytes);
    return new WasmRules(instance.exports as unknown as Exports);
  }

  start(setup: Setup) {
    const { size, shape, players, first, party } = setup;
    this.setup = setup;
    this.grid = createBoard(size, shape).grid;
    this.wasm.start(size, BOARD_SHAPES.indexOf(shape), players, first);
    if (!party) return;
    this.view().set(packOptions(party));
    this.wasm.startParty(party.seed);
  }

  /**
   * Goes on with any game, as long as its board is one that the game has. Only hints that were
   * asked for before are not known any more.
   */
  resume(state: Resumable) {
    const { board, players, party } = state;
    this.setup = { size: board.size, shape: board.shape, players: players.length, party };
    this.grid = board.grid;
    this.view().set(packState(state));
    this.wasm.readState(board.size, BOARD_SHAPES.indexOf(board.shape), players.length);
  }

  /** Returns false if it is not allowed. */
  play(action: Action): boolean {
    return this.wasm.play(...encodeAction(action, this.setup!.size)) === 1;
  }

  /** Plays many actions in one call, and returns how many of them were allowed in a row. */
  playAll(encoded: ArrayLike<number>): number {
    if (encoded.length > BUFFER_SIZE) throw new RangeError('Too many actions for one call');
    this.view().set(encoded);
    return this.wasm.playAll(encoded.length / 2);
  }

  /** Takes back the last thing that one of these players did. Returns false without any. */
  undo(people: readonly number[]): boolean {
    return this.wasm.undo(people.reduce((bits, id) => bits | (1 << id), 0)) === 1;
  }

  /** Where the luck of AI players starts, which has nothing to do with the luck of the game. */
  setLuck(seed: number) {
    this.wasm.setLuck(seed);
  }

  /** What an AI player would do next. Nothing happens yet. Not for games that are over. */
  chooseAction(level: Difficulty): Action {
    const choice = this.wasm.chooseAction(DIFFICULTIES.indexOf(level));
    return decodeAction(choice & 15, choice >> 4, this.setup!.size);
  }

  /** What a grandmaster would do who thinks for shorter or longer. Only for tests. */
  planAction(effort: number): Action {
    const choice = this.wasm.planAction(effort);
    return decodeAction(choice & 15, choice >> 4, this.setup!.size);
  }

  /** The best cell for right now, without using power-ups or looking ahead. */
  chooseMove(): Position {
    return this.toPosition(this.wasm.chooseMove());
  }

  /** What looking ahead finds the best move to be worth. Only for tests. */
  rateBestMove({ turns, effort }: SearchLimits): number {
    return this.wasm.rateBestMove(turns, effort);
  }

  getState(): Snapshot {
    const { size, shape, players, party } = this.setup!;
    const numbers = this.read(this.wasm.writeState());
    let at = 0;
    const next = () => numbers[at++];
    // The fourth is who has moved, which the moves say as well.
    const [currentPlayerId, moverId, winner] = [next(), next(), next(), next()];
    const nextRow = () => Array.from({ length: size }, () => unpackCell(next()));
    const board = { size, shape, grid: this.grid!, cells: Array.from({ length: size }, nextRow) };
    const isParty = next() === 1;
    return {
      ...{ board, currentPlayerId, moverId },
      winnerId: winner < 0 ? null : winner,
      phase: winner < 0 ? 'playing' : 'gameover',
      party: isParty ? readParty(next, party!, players, board) : null,
    };
  }

  /** How many actions there were, without those before `resume`. */
  getActionCount(): number {
    return this.wasm.getActionCount();
  }

  /** Where the last action made balls appear, once for each. Only power-ups do. */
  getLanded(): Position[] {
    return Array.from(this.read(this.wasm.writeLanded()), (cell) => this.toPosition(cell));
  }

  /** The waves of the last action, or of the last call to `playChain`. */
  getWaves(): FlatWave[] {
    const length = this.wasm.getWavesLength();
    const at = this.wasm.getWaves();
    const log = new Uint16Array(this.wasm.memory.buffer, at, length);
    const waves: FlatWave[] = [];
    for (let from = 0; from < length; ) {
      const [count, captured, lost] = log.subarray(from, from + 3);
      const middle = from + 3 + count;
      const exploded = [...log.subarray(from + 3, middle)];
      waves.push({ exploded, captured, destroyed: [...log.subarray(middle, middle + lost)] });
      from = middle + lost;
    }
    return waves;
  }

  /** What each player gets for the game, once it is over. */
  getScores(): (Tally & Feats)[] {
    const numbers = this.read(this.wasm.writeScores());
    return Array.from({ length: this.setup!.players }, (_, id) => {
      const [points, wins, chain, captures, comeback] = numbers.subarray(5 * id);
      return { points, wins, chain, captures, comeback: comeback < 0 ? null : comeback };
    });
  }

  getBoard(size: number, shape: BoardShape): FlatBoard {
    const numbers = this.read(this.wasm.writeBoard(size, BOARD_SHAPES.indexOf(shape)));
    const neighbors = Array.from({ length: size * size }, (_, cell) => {
      const at = 5 * cell + 1;
      return [...numbers.subarray(at, at + numbers[at - 1])];
    });
    const areas = [];
    for (let at = 5 * size * size; at < numbers.length; at += 4) areas.push([...numbers.subarray(at, at + 4)]);
    return { neighbors, areas };
  }

  /** Goes on with the reaction that won the game, which changes nothing about the game. */
  startChain() {
    this.wasm.startChain();
  }

  /** The same on a board where every cell has `extra` balls more or less than make it explode. */
  startFullChain(size: number, shape: BoardShape, extra: number) {
    this.wasm.startFullChain(size, BOARD_SHAPES.indexOf(shape), extra);
  }

  /** Plays the next waves and returns how many cells exploded. */
  playChain(waves: number): number {
    return this.wasm.playChain(waves);
  }

  private toPosition(cell: number): Position {
    const { size } = this.setup!;
    return { x: cell % size, y: Math.floor(cell / size) };
  }

  private read(length: number): Int32Array {
    return this.view().subarray(0, length);
  }

  /** The memory can grow in any call, even in `getBuffer`, which makes older views of it useless. */
  private view(): Int32Array {
    const at = this.wasm.getBuffer();
    const { buffer } = this.wasm.memory;
    if (this.numbers?.buffer !== buffer) this.numbers = new Int32Array(buffer, at, BUFFER_SIZE);
    return this.numbers!;
  }
}

/** From the lowest bit: 3 for the owner (6 is nobody, 7 a gap), 2 for what is special, 3 for how long. */
function unpackCell(packed: number): Cell | null {
  const owner = packed & 7;
  if (owner === 7) return null;
  const cell: Cell = { owner: owner === 6 ? null : owner, count: packed >> 8 };
  const special = (packed >> 3) & 3;
  if (special > 0) cell.special = { kind: SPECIAL_KINDS[special - 1], left: (packed >> 5) & 7 };
  return cell;
}

function packCell(cell: Cell | null): number {
  if (!cell) return 7;
  const { owner, count, special } = cell;
  const kind = special ? SPECIAL_KINDS.indexOf(special.kind) + 1 : 0;
  return (owner ?? 6) | (kind << 3) | ((special?.left ?? 0) << 5) | (count << 8);
}

/** The same numbers in the same order as `getState` reads. */
function packState({ board, moves, currentPlayerId, moverId, winnerId, party }: Resumable): number[] {
  const hasMoved = moves.reduce((bits, { playerId }) => bits | (1 << playerId), 0);
  return [
    ...[currentPlayerId, moverId, winnerId ?? -1, hasMoved],
    ...board.cells.flat().map(packCell),
    ...(party ? [1, ...packParty(party, board.size)] : [0]),
  ];
}

function packOptions(options: PartyOptions): number[] {
  const { hasCrates, zones, hasSpecialCells, stackSize, usesPerTurn, hasCatchUp, trailing } = options;
  return [
    ...[Number(hasCrates), ZONE_CHOICES.indexOf(zones), Number(hasSpecialCells)],
    ...[stackSize, usesPerTurn, Number(hasCatchUp), trailing.reduce((bits, id) => bits | (1 << id), 0)],
  ];
}

const OPTION_COUNT = 7;
const SKIP_STATES = [null, 'due', 'done'] as const;
/** How many power-ups the state has room for, for each player. */
const MAX_SAVED = 3;

function packParty(party: PartyState, size: number): number[] {
  const { zone, crates, shields, grounded, missed } = party;
  const toCell = ({ x, y }: Position) => y * size + x;
  const toPowerUp = (powerUp: PowerUp | undefined) => (powerUp ? POWER_UPS.indexOf(powerUp) : -1);
  return [
    ...packOptions(party),
    ...[party.random, party.round, party.turnsLeft, party.used, party.clearsLeft],
    ...(zone
      ? [ZONE_CHOICES.indexOf(zone.kind), zone.x, zone.y, zone.width, zone.height, zone.closesAt, zone.opensAt]
      : [ZONE_CHOICES.indexOf('none'), 0, 0, 0, 0, 0, 0]),
    ...party.points.flatMap((points, id) => {
      const [offer, saved] = [party.offers[id], party.saved[id]];
      const powerUps = [offer?.[0], offer?.[1], ...Array.from({ length: MAX_SAVED }, (_, i) => saved[i])];
      const skipped = SKIP_STATES.indexOf(party.skipped[id]);
      return [points, party.quietTurns[id], skipped, ...powerUps.map(toPowerUp)];
    }),
    ...[crates.length, ...crates.flatMap((crate) => [toCell(crate), Number(crate.isLocked)])],
    ...[shields.length, ...shields.flatMap((shield) => [toCell(shield), shield.playerId])],
    ...[grounded.length, ...grounded, missed.length, ...missed],
  ];
}

function readParty(
  next: () => number,
  options: PartyOptions,
  players: number,
  { size }: Board,
): PartyState {
  const toPosition = (cell: number) => ({ x: cell % size, y: Math.floor(cell / size) });
  const readList = <T>(read: () => T) => Array.from({ length: next() }, read);

  // Those never change.
  for (let i = 0; i < OPTION_COUNT; i++) next();
  const { seed, hasCrates, zones, hasSpecialCells, stackSize, usesPerTurn, hasCatchUp, trailing } = options;
  const [random, round, turnsLeft, used, clearsLeft] = [next(), next(), next(), next(), next()];
  const kind = ZONE_CHOICES[next()];
  const [x, y, width, height, closesAt, opensAt] = [next(), next(), next(), next(), next(), next()];
  const party: PartyState = {
    ...{ seed, hasCrates, zones, hasSpecialCells, stackSize, usesPerTurn, hasCatchUp, trailing },
    ...{ random, round, turnsLeft, used, clearsLeft },
    zone: kind === 'none' ? null : { kind: kind as ZoneKind, x, y, width, height, closesAt, opensAt },
    ...{ points: [], quietTurns: [], offers: [], saved: [] },
    ...{ crates: [], shields: [], grounded: [], skipped: [], missed: [] },
  };
  for (let id = 0; id < players; id++) {
    party.points.push(next());
    party.quietTurns.push(next());
    party.skipped.push(SKIP_STATES[next()]);
    const offer = [next(), next()].map((powerUp) => POWER_UPS[powerUp]) as [PowerUp, PowerUp];
    party.offers.push(offer[0] ? offer : null);
    const saved = Array.from({ length: MAX_SAVED }, next).filter((powerUp) => powerUp >= 0);
    party.saved.push(saved.map((powerUp) => POWER_UPS[powerUp]));
  }
  party.crates = readList(() => ({ ...toPosition(next()), isLocked: next() === 1 }));
  party.shields = readList(() => ({ ...toPosition(next()), playerId: next() }));
  party.grounded = readList(next);
  party.missed = readList(next);
  return party;
}
