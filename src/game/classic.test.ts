import { describe, expect, it } from 'vitest';
import { chooseMove } from './ai';
import games from './classicGames.json';
import { createGame, playAction } from './engine';
import { formatBoard } from './notation';
import type { BoardShape } from './shapes';
import { seededRandom } from './testing';
import type { Action, Position } from './types';

/**
 * Whole games recorded from the version tagged `classic-v1.0.0`. The rules of Classic mode
 * are finished, so if one of these fails, fix the code rather than the recording.
 */
describe('Classic mode', () => {
  it.each(games)('plays a recorded $size×$size $shape game exactly as before', (game) => {
    const { size, players, seed, actions, explosions, winnerId, board } = game;
    const random = seededRandom(seed);
    let state = createGame(players, players, size, [], game.shape as BoardShape);
    let exploded = 0;

    for (const recorded of actions) {
      let action: Action;
      if (typeof recorded === 'number') {
        action = { x: recorded % size, y: Math.floor(recorded / size) };
        expect(chooseMove(state, random)).toEqual(action satisfies Position);
      } else {
        action = recorded as 'skip' | 'handOver';
      }
      const result = playAction(state, action)!;
      for (const wave of result.move?.waves ?? []) exploded += wave.explosions.length;
      state = result.state;
    }

    expect({ board: formatBoard(state.board), winnerId: state.winnerId, exploded }).toEqual({
      board,
      winnerId,
      exploded: explosions,
    });
  });
});
