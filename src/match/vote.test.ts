import { describe, expect, it } from 'vitest';
import { PLAYER_COUNTS } from '../app/settings';
import { BOARD_SHAPES } from '../game/shapes';
import { seededRandom } from '../game/testing';
import { isFitting } from './surprise';
import { CHOICE_COUNT, drawChoices, findLeaders } from './vote';
import type { Choice } from './vote';

const CURRENT: Choice = {
  ...{ mode: 'classic', boardSize: 7, boardShape: 'ring' },
  ...{ hasCrates: false, zones: 'freeze', hasSpecialCells: true },
};

describe('the choices of a vote', () => {
  it('are three different boards that suit the players, with both modes among them', () => {
    for (const players of PLAYER_COUNTS) {
      const random = seededRandom(players);
      for (let i = 0; i < 50; i++) {
        const choices = drawChoices([], CURRENT, players, random);
        const shapes = choices.map(({ boardShape }) => boardShape);
        expect(new Set(shapes).size).toBe(CHOICE_COUNT);
        expect(shapes).not.toContain('ring');
        expect(new Set(choices.map(({ mode }) => mode)).size).toBe(2);
        for (const { boardSize, boardShape } of choices) {
          expect(isFitting(boardSize, boardShape, players)).toBe(true);
        }
      }
    }
  });

  it('leave what the host chose for Party games alone in Classic ones', () => {
    const choices = drawChoices([], CURRENT, 3, seededRandom(1));
    const classic = choices.filter(({ mode }) => mode === 'classic');
    expect(classic.length).toBeGreaterThan(0);
    for (const choice of classic) {
      expect(choice).toMatchObject({ hasCrates: false, zones: 'freeze', hasSpecialCells: true });
    }
  });

  it('prefer shapes that have not been played yet', () => {
    const played = BOARD_SHAPES.slice(0, 5);
    const past = played.map((boardShape) => ({ mode: 'classic' as const, boardSize: 7, boardShape }));
    for (let seed = 1; seed <= 20; seed++) {
      const choices = drawChoices(past, { ...CURRENT, boardShape: 'l' }, 3, seededRandom(seed));
      const shapes = choices.map(({ boardShape }) => boardShape);
      expect(shapes.sort()).toEqual(BOARD_SHAPES.slice(5).sort());
    }
  });
});

describe('the winner of a vote', () => {
  it('is one of those with the most votes', () => {
    expect(findLeaders([[1], [0, 2], []])).toEqual([1]);
    expect(findLeaders([[1], [0], []])).toEqual([0, 1]);
    expect(findLeaders([[], [], []])).toEqual([0, 1, 2]);
  });
});
