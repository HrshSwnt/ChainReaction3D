import { describe, expect, it } from 'vitest';
import { chooseMove } from './ai';
import { getValidMoves } from './board';
import { createGame, isLegalMove, playMove } from './engine';
import { parseBoard, seededRandom } from './testing';
import type { GameState } from './types';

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
