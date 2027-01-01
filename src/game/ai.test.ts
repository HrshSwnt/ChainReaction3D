import { describe, expect, it } from 'vitest';
import { chooseMove } from './ai';
import { getValidMoves } from './board';
import { createGame, isLegalMove, playAction, playMove } from './engine';
import { parseBoard } from './notation';
import { seededRandom } from './testing';
import { chooseTimeUpAction } from './timeUp';
import type { GameState, Position } from './types';

const onePlayedRound = [
  { x: 0, y: 0, playerId: 0 },
  { x: 0, y: 0, playerId: 1 },
];

describe('chooseMove', () => {
  it('takes a winning move', () => {
    const state: GameState = {
      ...createGame(2, 2, 3),
      board: parseBoard('a1 b1 ..', '.. .. ..', '.. .. a1'),
      moves: onePlayedRound,
    };
    expect(chooseMove(state, seededRandom(1))).toEqual({ x: 0, y: 0 });
  });

  it('captures a primed neighbour rather than leaving the threat', () => {
    const state: GameState = {
      ...createGame(2, 2, 5),
      board: parseBoard(
        'a1 b2 .. .. ..',
        '.. .. .. .. ..',
        '.. .. .. .. ..',
        '.. .. .. .. ..',
        '.. .. .. .. b1',
      ),
      moves: onePlayedRound,
    };
    expect(chooseMove(state, seededRandom(1))).toEqual({ x: 0, y: 0 });
  });

  it('works against a player it is moving for', () => {
    const state: GameState = {
      ...createGame(2, 1, 5),
      board: parseBoard(
        '.. .. .. .. ..',
        '.. .. b2 .. ..',
        '.. b2 a3 b2 ..',
        '.. .. b2 .. ..',
        '.. .. .. .. b1',
      ),
      moves: onePlayedRound,
    };
    const ballsOf = (owner: number, move: Position) =>
      playMove(state, move)!
        .state.board.cells.flat()
        .reduce((sum, cell) => sum + (cell.owner === owner ? cell.count : 0), 0);

    const handed = playAction(state, 'handOver')!.state;
    for (let seed = 1; seed <= 10; seed++) {
      const spiteful = chooseMove(handed, seededRandom(seed))!;
      const helpful = chooseMove(handed, seededRandom(seed), 0)!;
      expect(isLegalMove(handed, spiteful)).toBe(true);
      expect(ballsOf(1, spiteful)).toBeGreaterThan(ballsOf(1, helpful));
    }

    // Once they have run out of time as well, the AI is on the player's side again.
    const settled = chooseTimeUpAction(handed, 'next') as Position;
    expect(ballsOf(1, settled)).toBe(ballsOf(1, { x: 2, y: 2 }));
  });

  it.each([
    { rows: ['.. a1 b1', '.. .. a1', 'b1 .. ..'], winningMove: { x: 2, y: 0 } },
    { rows: ['b1 .. .. ..', 'a1 .. .. ..', '.. .. .. ..', '.. .. .. ..'], winningMove: { x: 0, y: 0 } },
  ])('sets up its own win when moving for someone else: $rows', ({ rows, winningMove }) => {
    const state: GameState = {
      ...createGame(2, 1, rows.length),
      board: parseBoard(...rows),
      moves: onePlayedRound,
    };
    const handed = playAction(state, 'handOver')!.state;
    for (let seed = 1; seed <= 20; seed++) {
      const after = playMove(handed, chooseMove(handed, seededRandom(seed))!)!.state;
      expect(playMove(after, winningMove)!.state.winnerId).toBe(1);
    }
  });

  it('makes running out of time cost far more than a helpful move would', () => {
    const countWins = (isHelped: boolean) => {
      let wins = 0;
      for (let seed = 1; seed <= 40; seed++) {
        const random = seededRandom(seed);
        const lateId = seed % 2;
        let state = createGame(2, 2, 5);
        while (state.phase === 'playing') {
          const isLate = state.currentPlayerId === lateId && random() < 0.3;
          if (isLate) state = playAction(state, 'handOver')!.state;
          const goodFor = isHelped ? state.currentPlayerId : state.moverId;
          state = playMove(state, chooseMove(state, random, goodFor)!)!.state;
        }
        if (state.winnerId === lateId) wins++;
      }
      return wins;
    };
    expect(countWins(true)).toBeGreaterThanOrEqual(16);
    expect(countWins(false)).toBeLessThanOrEqual(6);
  });

  it('does not hand over the win when it has any other choice', () => {
    const state: GameState = {
      ...createGame(2, 1, 3),
      board: parseBoard('a1 b1 ..', '.. .. ..', '.. .. ..'),
      moves: onePlayedRound,
    };
    const handed = playAction(state, 'handOver')!.state;
    for (let seed = 1; seed <= 10; seed++) {
      expect(playMove(handed, chooseMove(handed, seededRandom(seed))!)!.state.winnerId).toBeNull();
    }
  });

  it.each([2, 4, 6])('finishes a %i-player AI game using only legal moves', (playerCount) => {
    const random = seededRandom(playerCount);
    let state = createGame(playerCount, playerCount, 7);
    while (state.phase === 'playing') {
      const move = chooseMove(state, random)!;
      expect(isLegalMove(state, move)).toBe(true);
      state = playMove(state, move)!.state;
    }
    expect(state.winnerId).not.toBeNull();
  });

  it('beats a player who moves at random', () => {
    let wins = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const random = seededRandom(seed);
      const aiId = seed % 2;
      let state = createGame(2, 2, 5);
      while (state.phase === 'playing') {
        const options = getValidMoves(state.board, state.currentPlayerId);
        const move =
          state.currentPlayerId === aiId
            ? chooseMove(state, random)!
            : options[Math.floor(random() * options.length)];
        state = playMove(state, move)!.state;
      }
      if (state.winnerId === aiId) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(18);
  });
});
