import { WasmRules } from '../../wasm/rules';
import type { FlatWave } from '../../wasm/rules';
import type { Difficulty } from '../game/difficulty';
import { getNeighbors } from '../game/board';
import { playAction } from '../game/engine';
import type { Action, ActionResult, Board, GameState, Position, Wave } from '../game/types';
import type { Engine } from './engine';

/** Plays with rules and AI players that were built to WebAssembly. */
export class WasmEngine implements Engine {
  /** Counts up whenever another reaction takes over from the one that goes on after a game. */
  private chain = 0;

  private constructor(private readonly rules: WasmRules) {}

  static async create(bytes: BufferSource): Promise<WasmEngine> {
    return new WasmEngine(await WasmRules.load(bytes));
  }

  playAction(state: GameState, action: Action): ActionResult | null {
    // A hint changes nothing but the list of what was done, which is kept here.
    if (action === 'hint') return playAction(state, action);
    this.rules.resume(state);
    if (!this.rules.play(action)) return null;

    const { board, currentPlayerId: playerId, moverId } = state;
    const after: GameState = {
      ...state,
      ...this.rules.getState(),
      actions: [...state.actions, { action, moverId }],
    };
    if (action === 'handOver') {
      // Nothing else is new, and whoever draws it can tell by this.
      return { move: null, state: { ...after, board, party: state.party } };
    }
    if (action === 'skip') return { move: null, state: after };
    if ('pick' in action) return { move: null, state: { ...after, board } };

    const waves = this.rules.getWaves().map((wave) => toWave(wave, board));
    if ('use' in action) {
      const landed = this.rules.getLanded();
      return { move: null, effect: { action, playerId, landed, waves }, state: after };
    }
    const move = { x: action.x, y: action.y, playerId };
    const next = { ...after, moves: [...state.moves, move] };
    return { move: { move, waves, state: next }, state: next };
  }

  chooseAction(
    state: GameState,
    random: () => number = Math.random,
    difficulty: Difficulty = 'medium',
  ): Action | null {
    if (state.phase !== 'playing') return null;
    this.think(state, random);
    return this.rules.chooseAction(difficulty);
  }

  chooseMove(
    state: GameState,
    random: () => number = Math.random,
    playerId: number = state.moverId,
  ): Position | null {
    if (state.phase !== 'playing') return null;
    this.think({ ...state, moverId: playerId }, random);
    return this.rules.chooseMove();
  }

  *continueReaction(board: Board, winnerId: number): Generator<Wave, void> {
    const players = Array.from({ length: winnerId + 1 }, (_, id) => ({ id, name: '', isAI: true }));
    this.rules.resume({
      ...{ board, players, moves: [], party: null },
      ...{ currentPlayerId: winnerId, moverId: winnerId, winnerId, phase: 'gameover' },
    });
    this.rules.startChain();
    const chain = ++this.chain;
    while (chain === this.chain && this.rules.playChain(1) > 0) {
      for (const wave of this.rules.getWaves()) yield toWave(wave, board);
    }
  }

  private think(state: GameState, random: () => number) {
    this.rules.resume(state);
    this.rules.setLuck(Math.floor(random() * 2 ** 32));
  }
}

export async function loadWasmEngine(file: string): Promise<WasmEngine> {
  const response = await fetch(file);
  if (!response.ok) throw new Error(`Could not load ${file}: ${response.status}`);
  return WasmEngine.create(await response.arrayBuffer());
}

function toWave({ exploded, captured, destroyed }: FlatWave, board: Board): Wave {
  const toPosition = (cell: number) => ({ x: cell % board.size, y: Math.floor(cell / board.size) });
  const explosions = exploded.map((cell) => {
    const from = toPosition(cell);
    return { from, to: getNeighbors(board, from) };
  });
  const wave: Wave = { explosions, captured };
  if (destroyed.length > 0) wave.destroyed = destroyed.map(toPosition);
  return wave;
}
