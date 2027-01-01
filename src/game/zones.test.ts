import { describe, expect, it } from 'vitest';
import { allPositions, createBoard } from './board';
import {
  createGame,
  getLegalMoves,
  isTurnGoingOn,
  playAction,
  playMove,
  undo,
} from './engine';
import { formatBoard, parseBoard } from './notation';
import { CRATE_ROUNDS } from './party';
import { BOARD_SHAPES } from './shapes';
import { seededRandom } from './testing';
import type { Action, GameState, Move, PartyState, PowerUp, Zone, ZoneChoice } from './types';
import { CLOSED_ROUNDS, getZoneAreas, isInArea } from './zones';

/** The left two columns of a 4×4 board, closed for rounds 7 to 9. */
const ZONE: Zone = { kind: 'closed', x: 0, y: 0, width: 2, height: 4, closesAt: 7, opensAt: 10 };

/** A game with player 0 to move. The zone is closed unless `changes` say otherwise. */
function game(rows: string[], changes: Partial<PartyState> = {}): GameState {
  const state = createGame(2, 0, rows.length, [], 'square', { seed: 1 });
  const moves = state.players.map(({ id }): Move => ({ x: 0, y: 0, playerId: id }));
  const party = { ...state.party!, round: 7, zone: ZONE, ...changes };
  return { ...state, board: parseBoard(...rows), moves, party };
}

function act(state: GameState, action: Action): GameState {
  const result = playAction(state, action);
  if (!result) throw new Error(`Not allowed: ${JSON.stringify(action)}`);
  return result.state;
}

const at = (x: number, y: number) => ({ x, y });
const holding = (...powerUps: PowerUp[]) => ({ saved: [powerUps, []] });
const isInside = (position: { x: number; y: number }) => isInArea(ZONE, position);

const OPEN = ['a1 .. a1 ..', '.. .. .. ..', '.. b2 a2 ..', '.. .. .. b1'];
/** Nothing outside the zone is left for player a. */
const CROWDED = ['a1 .. b1 b1', '.. .. b1 b1', '.. .. b1 b1', '.. .. b1 b1'];

describe('closed zones', () => {
  it('keep balls out of every cell inside, one’s own included', () => {
    const state = game(OPEN);
    expect(playAction(state, at(0, 0))).toBeNull();
    expect(playAction(state, at(1, 1))).toBeNull();
    expect(getLegalMoves(state)).toHaveLength(7);
    expect(getLegalMoves(state).some(isInside)).toBe(false);
  });

  it('let balls in before they close and after they open', () => {
    for (const round of [6, 10]) {
      expect(getLegalMoves(game(OPEN, { round })).filter(isInside)).toHaveLength(7);
    }
  });

  it('let reactions through, which can capture cells inside', () => {
    const state = act(game(['.. .. .. ..', '.. b1 a3 ..', '.. .. .. ..', '.. .. .. b1']), at(2, 1));
    expect(formatBoard(state.board)[1]).toBe('.. a2 .. a1');
  });

  it('cost a turn if they leave someone without a move, and say so', () => {
    const state = { ...game(CROWDED, { turnsLeft: 1, points: [3, 3], quietTurns: [5, 0] }), currentPlayerId: 1, moverId: 1 };
    const after = act(state, at(2, 0));
    expect(after.currentPlayerId).toBe(1);
    expect(after.party).toMatchObject({ missed: [0], round: 8, points: [0, 3] });
    // Nothing is missed on the next turn, when the zone is gone.
    expect(act({ ...after, party: { ...after.party!, round: 9 } }, at(2, 1))).toMatchObject({
      currentPlayerId: 0,
      party: { missed: [], zone: null },
    });
  });

  it('cost someone a turn who is grounded with all their cells inside', () => {
    const state = game(['b1 .. .. ..', '.. .. .. ..', '.. .. .. ..', '.. .. .. a1'], holding('grounded'));
    const after = act(act(state, { use: 'grounded', playerId: 1 }), at(3, 3));
    expect(after).toMatchObject({ currentPlayerId: 0, party: { missed: [1], grounded: [] } });
  });

  it('end the turn of someone whose power-up leaves them without a move', () => {
    // The ball inside keeps them in the game.
    const rows = ['a1 .. .. ..', '.. .. .. ..', '.. .. .. b1', '.. .. b1 a1'];
    const shields = [at(3, 2), at(2, 3)].map((position) => ({ ...position, playerId: 1 }));
    const state = game(rows, { ...holding('fuse'), grounded: [0], shields });
    const after = act(state, { use: 'fuse', at: at(3, 3) });
    expect(after).toMatchObject({ currentPlayerId: 1, party: { missed: [0], grounded: [] } });
    expect(isTurnGoingOn({ use: 'fuse', at: at(3, 3) }, after)).toBe(false);
  });

  it('keep out the extra ball from Double, but no other power-up', () => {
    const state = game(OPEN, holding('double', 'fuse'));
    expect(playAction(state, { use: 'double', at: at(0, 0) })).toBeNull();
    expect(playAction(state, { use: 'double', at: at(2, 0) })).not.toBeNull();
    expect(playAction(state, { use: 'fuse', at: at(0, 0) })).not.toBeNull();
    const thief = game(OPEN, holding('steal'));
    expect(playAction(thief, { use: 'steal', at: at(1, 2) })).not.toBeNull();
  });
});

describe('zones that clear', () => {
  const CLEAR: Zone = { ...ZONE, kind: 'clear' };
  /** Player b moves last in round 6, so the zone clears after it. */
  const clear = (rows: string[], changes: Partial<PartyState> = {}) => {
    const state = game(rows, { round: 6, turnsLeft: 1, zone: CLEAR, ...changes });
    return act({ ...state, currentPlayerId: 1, moverId: 1 }, at(3, 3));
  };

  it('take away everything inside, but nothing outside', () => {
    const shields = [{ ...at(1, 2), playerId: 1 }];
    const crates = [at(1, 1), at(2, 1)].map((position) => ({ ...position, isLocked: false }));
    const after = clear(OPEN, { shields, crates });
    expect(formatBoard(after.board)).toEqual(['.. .. a1 ..', '.. .. .. ..', '.. .. a2 b1', '.. .. b1 ..']);
    expect(after.party).toMatchObject({ shields: [], crates: [{ x: 2, y: 1 }], missed: [] });
  });

  it('knock out whoever has everything inside', () => {
    const after = clear(['a1 .. .. ..', '.. .. .. ..', '.. .. .. ..', '.. .. .. ..']);
    expect(after).toMatchObject({ phase: 'gameover', winnerId: 1, party: { zone: null } });
  });

  it('move on to the next player if they knock out the one whose turn it would be', () => {
    const three = game(['a1 .. c1 ..', '.. .. .. ..', '.. b1 .. ..', '.. .. b1 ..'], { round: 6, zone: CLEAR });
    const players = [0, 1, 2].map((id) => ({ id, isAI: false, name: '' }));
    const moves = players.map(({ id }) => ({ x: 0, y: 0, playerId: id }));
    const { party: start } = createGame(3, 0, 4, [], 'square', { seed: 1 });
    const party = { ...start!, round: 6, turnsLeft: 1, zone: CLEAR };
    const after = act({ ...three, players, moves, party, currentPlayerId: 2, moverId: 2 }, at(3, 0));
    expect(after).toMatchObject({ phase: 'playing', currentPlayerId: 1, party: { round: 7 } });
  });

  it('do nothing if nobody would be left', () => {
    const board = ['a1 .. .. ..', '.. .. .. ..', '.. b1 .. ..', '.. .. .. ..'];
    const state = game(board, { round: 6, turnsLeft: 1, zone: CLEAR });
    const after = act({ ...state, currentPlayerId: 1, moverId: 1 }, 'skip');
    expect(formatBoard(after.board)).toEqual(board);
    expect(after.party!.zone).toBeNull();
  });

  it('swallow balls, without making cells beside them explode any sooner', () => {
    const state = game(['.. .. .. ..', '.. .. a2 ..', '.. .. .. ..', '.. .. .. b1'], { zone: CLEAR });
    expect(playAction(state, at(1, 1))).toBeNull();
    const calm = act(state, at(2, 1));
    expect(formatBoard(calm.board)[1]).toBe('.. .. a3 ..');
    const { move, state: after } = playAction({ ...calm, currentPlayerId: 0, moverId: 0 }, at(2, 1))!;
    expect(formatBoard(after.board)).toEqual(['.. .. a1 ..', '.. .. .. a1', '.. .. a1 ..', '.. .. .. b1']);
    expect(move!.waves[0].destroyed).toEqual([at(1, 1)]);
  });

  it('happen at most twice in a game', () => {
    for (const choice of ['mixed', 'clear'] as const) {
      const kinds = [1, 2, 3].flatMap((seed) => {
        const inOrder = listZones(watch(choice, seed, 60).zones).map(({ kind }) => kind);
        expect(inOrder.filter((kind) => kind === 'clear').length).toBeLessThanOrEqual(2);
        if (choice === 'clear') expect(inOrder.slice(0, 2)).toEqual(['clear', 'clear']);
        return inOrder;
      });
      expect(new Set(kinds).size).toBe(3);
    }
  });
});

describe('zones that freeze', () => {
  const FREEZE: Zone = { ...ZONE, kind: 'freeze' };
  const frozen = (rows: string[], changes: Partial<PartyState> = {}) =>
    game(rows, { zone: FREEZE, ...changes });

  it('swallow balls and leave those inside as they are', () => {
    const rows = ['.. .. .. ..', '.. b3 a3 ..', '.. .. .. ..', '.. .. .. b1'];
    const after = act(frozen(rows), at(2, 1));
    expect(formatBoard(after.board)).toEqual(['.. .. a1 ..', '.. b3 .. a1', '.. .. a1 ..', '.. .. .. b1']);
  });

  it('keep every power-up out', () => {
    const at12 = at(1, 2);
    for (const use of ['double', 'fuse', 'shield', 'steal'] as const) {
      const state = frozen(['.. .. .. ..', '.. .. .. ..', 'a1 a1 a1 ..', '.. b1 .. b1'], holding(use));
      expect(playAction(state, { use, at: use === 'steal' ? at(1, 3) : at12 })).toBeNull();
    }
    // Frozen cells are not next to anything either.
    const thief = frozen(['.. .. .. ..', '.. a1 b1 ..', '.. .. .. ..', '.. .. .. a1'], holding('steal'));
    expect(playAction(thief, { use: 'steal', at: at(2, 1) })).toBeNull();
    for (let random = 1; random <= 20; random++) {
      const state = frozen(OPEN, { ...holding('scatter'), random });
      const { landed } = playAction(state, { use: 'scatter' })!.effect!;
      expect(landed).toHaveLength(3);
      expect(landed.some(isInside)).toBe(false);
    }
  });

  it('hand someone’s frozen balls to whoever takes their last one outside', () => {
    const rows = ['b2 .. .. ..', '.. b1 .. ..', '.. .. .. b1', '.. .. .. a1'];
    const three = withThirdPlayer(frozen(rows), at(2, 0));
    const after = act(three, at(3, 3));
    expect(after.phase).toBe('playing');
    expect(formatBoard(after.board)).toEqual(['a2 .. c1 ..', '.. a1 .. ..', '.. .. .. a2', '.. .. a1 ..']);
    // Stealing it does the same.
    const thief = { ...three, party: { ...three.party!, saved: [['steal'], [], []] as PowerUp[][] } };
    const stolen = act(thief, { use: 'steal', at: at(3, 2) });
    expect(formatBoard(stolen.board).slice(0, 2)).toEqual(['a2 .. c1 ..', '.. a1 .. ..']);
  });

  it('win the game with the last opponent’s last ball outside', () => {
    const after = act(frozen(['b2 .. .. ..', '.. .. .. ..', '.. .. .. b1', '.. .. .. a1']), at(3, 3));
    expect(after).toMatchObject({ phase: 'gameover', winnerId: 0, party: { zone: null } });
  });

  it('keep someone in who had nothing outside to begin with', () => {
    const rows = ['b2 .. .. ..', '.. .. .. ..', '.. .. .. ..', '.. .. .. a1'];
    const after = act(frozen(rows), at(3, 3));
    expect(after).toMatchObject({ phase: 'playing', currentPlayerId: 1 });
    expect(formatBoard(after.board)[0]).toBe('b2 .. .. ..');
    expect(getLegalMoves(after)).toHaveLength(6);
  });

  it('let any reaction come to an end, however full the board is', () => {
    const rows = ['b1 .. a2 a1', '.. .. a3 a2', '.. .. a3 a2', '.. .. a2 a1'];
    const after = act(frozen(rows), at(3, 0));
    expect(after.phase).toBe('playing');
  });
});

/** Adds a player with one ball. */
function withThirdPlayer(state: GameState, { x, y }: { x: number; y: number }): GameState {
  const { party, players, moves } = createGame(3, 0, 4, [], 'square', { seed: 1 });
  const board = structuredClone(state.board);
  board.cells[y][x] = { owner: 2, count: 1 };
  const all = players.map(({ id }): Move => ({ x: 0, y: 0, playerId: id }));
  const { round, zone } = state.party!;
  return { ...state, board, players, moves: [...moves, ...all], party: { ...party!, round, zone } };
}

/** What the zone is like in every round of a game where little happens. */
function watch(choice: ZoneChoice, seed = 1, rounds = 20) {
  const random = seededRandom(seed);
  let state = createGame(2, 0, 9, [], 'square', { seed, zones: choice });
  const zones: (Zone | null)[] = [];
  while (zones.length < rounds && state.phase === 'playing') {
    if (state.party!.round === zones.length) zones.push(state.party!.zone);
    const moves = getLegalMoves(state);
    // Small steps, so that the game goes on for long enough.
    const calm = moves.filter((move) => playMove(state, move)!.waves.length === 0);
    const options = calm.length > 0 ? calm : moves;
    state = act(state, options[Math.floor(random() * options.length)]);
  }
  return { zones, state };
}

const listZones = (zones: (Zone | null)[]) =>
  zones.filter((zone, round): zone is Zone => zone?.closesAt === round);

describe('the zone schedule', () => {
  it('closes a zone for three rounds between crates, and announces it a round before', () => {
    const { zones } = watch('closed');
    const rounds = zones.flatMap((zone, round) => (zone ? [round] : []));
    expect(rounds).toEqual([6, 7, 8, 9, 11, 12, 13, 14, 16, 17, 18, 19]);
    expect(zones[6]).toMatchObject({ closesAt: 7, opensAt: 7 + CLOSED_ROUNDS });
    expect(zones[6]!.opensAt).toBe(2 * CRATE_ROUNDS);
    expect(zones[9]).toEqual(zones[6]);
    expect(zones[11]).not.toEqual(zones[6]);
  });

  it('leaves zones out if the game has none', () => {
    expect(watch('none').zones.every((zone) => zone === null)).toBe(true);
  });

  it('closes the same zones again after undoing', () => {
    const { state } = watch('closed');
    const { action } = state.actions.at(-1)!;
    expect(act(undo(state), action)).toEqual(state);
  });
});

describe('getZoneAreas', () => {
  const boards = BOARD_SHAPES.flatMap((shape) => [5, 7, 9, 11].map((size) => ({ shape, size })));

  it.each(boards)('covers about a third of a $size×$size $shape board', ({ shape, size }) => {
    const board = createBoard(size, shape);
    const cells = allPositions(board);
    const areas = getZoneAreas(board);
    expect(areas.length).toBeGreaterThanOrEqual(8);
    // Every cell can be in one, so that nowhere is always safe.
    const isCovered = cells.every((cell) => areas.some((area) => isInArea(area, cell)));
    expect(isCovered).toBe(true);
    for (const area of areas) {
      const share = cells.filter((cell) => isInArea(area, cell)).length / cells.length;
      expect(share).toBeGreaterThanOrEqual(0.25);
      expect(share).toBeLessThanOrEqual(0.4);
    }
  });
});
