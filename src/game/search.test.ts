import { describe, expect, it } from 'vitest';
import { ALL_DOOMED, evaluateBoard } from './ai';
import { allPositions, cloneBoard, getCell, getCriticalMass, getNeighbors } from './board';
import { createGame, getLegalMoves, isAlive, playAction, playMove } from './engine';
import { parseBoard } from './notation';
import { getTargets } from './powerUps';
import { searchMove } from './search';
import { BOARD_SHAPES } from './shapes';
import { seededRandom } from './testing';
import { SPECIAL_KINDS, ZONE_KINDS } from './types';
import type { GameState, Position } from './types';
import { clearArea, isDoomed } from './zones';

const UNLIMITED = Infinity;

/** What a board is worth to a player, as the search should see it. */
function rate(state: GameState, playerId: number): number {
  if (state.winnerId !== null) return state.winnerId === playerId ? 1000 : -1000;
  if (!isAlive(state, playerId)) return -1000;
  const { board, party } = state;
  if (state.currentPlayerId !== playerId) return evaluateBoard(board, playerId, party);
  const lasting = allPositions(board).filter((position) => !isDoomed(party, position));
  const hasLasting = lasting.some((position) => getCell(board, position)!.owner === playerId);
  // Nobody can get at their cells before they move.
  return lasting.reduce((score, position) => {
    const { owner, count } = getCell(board, position)!;
    if (owner !== playerId) return score - count;
    const mass = getCriticalMass(board, position);
    return score + count + 4 - mass + (count >= mass - 1 ? 2 : 0);
  }, hasLasting ? 0 : -ALL_DOOMED);
}

/** What a player can be sure of some turns from now, found the slow way. */
function foresee(state: GameState, playerId: number, turns: number): number {
  const isOver = state.winnerId !== null || !isAlive(state, playerId);
  if (isOver || turns === 0) return rate(state, playerId);
  const values = getLegalMoves(state).map((move) =>
    foresee(playMove(state, move)!.state, playerId, turns - 1),
  );
  if (values.length === 0) return rate(state, playerId);
  return state.currentPlayerId === playerId ? Math.max(...values) : Math.min(...values);
}

function playRandomly(state: GameState, moveCount: number, random: () => number): GameState {
  for (let i = 0; i < moveCount && state.phase === 'playing'; i++) {
    const moves = getLegalMoves(state);
    state = playMove(state, moves[Math.floor(random() * moves.length)])!.state;
  }
  return state;
}

/** Checks that no other move has a better worst case. */
function expectBestMove(state: GameState) {
  const playerId = state.currentPlayerId;
  const turns = state.players.length;
  const { position, score } = searchMove(state, { turns, effort: UNLIMITED }, () => 0)!;
  const value = (move: Position) => foresee(playMove(state, move)!.state, playerId, turns - 1);
  expect(value(position)).toBe(Math.max(...getLegalMoves(state).map(value)));
  // Wins and losses are worth far more in the search, and sooner or later ones differ.
  if (Math.abs(score) < 1000) expect(score).toBe(value(position));
  else expect(Math.sign(score) * 1000).toBe(value(position));
}

describe('searchMove', () => {
  it.each(BOARD_SHAPES)('finds the move with the best worst case on a %s board', (shape) => {
    for (let seed = 1; seed <= 12; seed++) {
      const random = seededRandom(seed);
      const game = createGame(2, 2, 5, [], shape);
      const state = playRandomly(game, 4 + seed * 2, random);
      if (state.phase === 'playing') expectBestMove(state);
    }
  });

  it('does so against two others as well', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const state = playRandomly(createGame(3, 3, 4), 3 + seed * 2, seededRandom(seed));
      const areAllIn = state.players.every(({ id }) => isAlive(state, id));
      if (state.phase === 'playing' && areAllIn) expectBestMove(state);
    }
  });

  it.each(['shield', 'grounded', 'skip'] as const)('takes %s into account', (use) => {
    for (let seed = 1; seed <= 20; seed++) {
      // One's own, and then one that somebody else used.
      for (const isOwn of [true, false]) {
        const game = createGame(2, 2, 4, [], 'square', { seed });
        const start = playRandomly(game, 8 + seed, seededRandom(seed));
        // Without crates, whose luck the search does not know.
        const saved: GameState = {
          ...start,
          party: { ...start.party!, round: 1, crates: [], saved: [[use], [use]] },
        };
        const at = getTargets(saved, use)[seed % 3];
        if (start.phase !== 'playing' || !at) continue;
        const otherId = 1 - start.currentPlayerId;
        const aim = use !== 'shield' ? { use, playerId: otherId } : { use, at };
        let state = playAction(saved, aim)!.state;
        if (!isOwn) state = playRandomly(state, 1, seededRandom(seed));
        if (state.phase === 'playing') expectBestMove(state);
      }
    }
  });

  it.each(ZONE_KINDS)('takes a %s zone into account when it closes or opens', (kind) => {
    for (let seed = 1; seed <= 20; seed++) {
      // Some of them with little left outside, where the most can go wrong.
      const start = playRandomly(createGame(2, 2, 4, [], 'square', { seed }), 4 + seed, seededRandom(seed));
      if (start.phase !== 'playing') continue;
      // Without crates, whose luck the search does not know.
      for (const [closesAt, opensAt] of [[1, 4], [2, 5], [0, 2]]) {
        const zone = { kind, x: seed % 3, y: 0, width: 2, height: 3, closesAt, opensAt };
        const board = cloneBoard(start.board);
        if (kind === 'clear' && closesAt <= 1) clearArea(board, zone);
        const state = { ...start, board, party: { ...start.party!, round: 1, crates: [], zone } };
        if (state.players.every(({ id }) => isAlive(state, id))) expectBestMove(state);
      }
    }
  });

  it('takes special cells into account', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const random = seededRandom(seed);
      const start = playRandomly(createGame(2, 2, 4, [], 'square', { seed }), 4 + seed, random);
      if (start.phase !== 'playing') continue;
      const board = cloneBoard(start.board);
      for (const position of allPositions(board)) {
        const cell = getCell(board, position)!;
        const kind = SPECIAL_KINDS[Math.floor(random() * 6)];
        if (!kind || (kind === 'block' && cell.owner !== null)) continue;
        if (kind === 'unstable' && getNeighbors(board, position).length < 3) continue;
        cell.special = { kind, left: 1 + Math.floor(random() * 3) };
      }
      // Without crates, whose luck the search does not know.
      expectBestMove({ ...start, board, party: { ...start.party!, round: 1, crates: [] } });
    }
  });

  it('wins at once if it can', () => {
    const state: GameState = {
      ...createGame(2, 2, 3),
      board: parseBoard('a1 b1 ..', '.. .. ..', '.. .. a1'),
      moves: [0, 1].map((playerId) => ({ x: 0, y: 0, playerId })),
    };
    const move = searchMove(state, { turns: 4, effort: UNLIMITED }, seededRandom(1));
    expect(move?.position).toEqual({ x: 0, y: 0 });
  });

  it('still has a move when it runs out of effort', () => {
    const state = playRandomly(createGame(4, 4, 7), 30, seededRandom(1));
    for (const effort of [0, 1, 60, 500, 5000]) {
      const { position } = searchMove(state, { turns: 6, effort }, seededRandom(1))!;
      expect(playMove(state, position)).not.toBeNull();
    }
  });

  it('leaves the game as it is', () => {
    const state = playRandomly(createGame(2, 2, 5, [], 'ring', { seed: 3 }), 20, seededRandom(1));
    const before = structuredClone(state);
    searchMove(state, { turns: 4, effort: 10_000 }, seededRandom(1));
    expect(state).toEqual(before);
  });
});
