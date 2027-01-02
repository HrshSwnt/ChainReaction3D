import { describe, expect, it } from 'vitest';
import { PLAYER_COUNTS } from '../app/settings';
import { BOARD_SHAPES } from '../game/shapes';
import { seededRandom } from '../game/testing';
import { isFitting, pickSurprise } from './surprise';
import type { Setup, Surprise } from './surprise';

const START: Setup = { mode: 'classic', boardSize: 7, boardShape: 'square' };

function playSeries(surprise: Exclude<Surprise, 'none'>, players: number, length: number, seed: number) {
  const random = seededRandom(seed);
  const past = [START];
  while (past.length < length) past.push(pickSurprise(past, surprise, players, random));
  return past;
}

describe('pickSurprise', () => {
  it('goes through every shape before any comes back, and never repeats one at once', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const shapes = playSeries('board', 3, 10, seed).map(({ boardShape }) => boardShape);
      expect(new Set(shapes.slice(0, 8)).size).toBe(BOARD_SHAPES.length);
      shapes.slice(1).forEach((shape, i) => expect(shape).not.toBe(shapes[i]));
    }
  });

  it('only changes the mode if asked to, and then plays both equally often', () => {
    for (let seed = 1; seed <= 20; seed++) {
      expect(playSeries('board', 3, 7, seed).every(({ mode }) => mode === 'classic')).toBe(true);
      const party = playSeries('all', 3, 10, seed).filter(({ mode }) => mode === 'party');
      expect(party).toHaveLength(5);
    }
  });

  it('always finds a board that suits the number of players', () => {
    for (const players of PLAYER_COUNTS) {
      for (const shape of BOARD_SHAPES) {
        expect([5, 7, 9, 11].some((size) => isFitting(size, shape, players))).toBe(true);
      }
      for (const { boardSize, boardShape } of playSeries('all', players, 10, players).slice(1)) {
        expect(isFitting(boardSize, boardShape, players)).toBe(true);
      }
    }
    expect(isFitting(5, 'corner', 6)).toBe(false);
    expect(isFitting(9, 'square', 2)).toBe(false);
    expect(isFitting(11, 'square', 6)).toBe(false);
  });

  it('varies the size as well', () => {
    const sizes = playSeries('board', 3, 5, 1).map(({ boardSize }) => boardSize);
    expect(new Set(sizes).size).toBeGreaterThan(2);
  });
});
