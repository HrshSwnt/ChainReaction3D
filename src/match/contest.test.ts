import { describe, expect, it } from 'vitest';
import { createFeats } from '../game/awards';
import { findHintSeats, findTrailing } from './contest';
import type { SeatScore } from './contest';

type Counts = [points: number, wins: number];

function createScore(seat: number | null, series: Counts, room: Counts): SeatScore {
  const toTally = ([points, wins]: Counts) => ({ points, wins });
  const common = { name: 'A', isAI: false, game: null, trophies: 0, feats: createFeats() };
  return { ...common, seat, series: toTally(series), room: toTally(room) };
}

const scores = [
  createScore(2, [4, 1], [4, 1]),
  createScore(0, [1, 0], [9, 2]),
  createScore(1, [4, 2], [5, 2]),
  createScore(null, [30, 9], [30, 9]), // Has left, so nobody has to catch up with them.
];

describe('who gets hints', () => {
  const single = {
    ...{ hintsFor: 'behind' as const, scoring: 'points' as const },
    ...{ gameCount: 1, scores, series: null },
  };
  const series = { ...single, gameCount: 3, series: { length: 3, played: 1 } };

  it('is everyone, unless it is only for those who are behind', () => {
    expect(findHintSeats({ ...single, hintsFor: 'all' })).toBeNull();
  });

  it('depends on the total, or on the series while there is one', () => {
    expect(findHintSeats(single)).toEqual([2, 1]);
    expect(findHintSeats(series)).toEqual([0]);
    expect(findHintSeats({ ...single, series: { length: 3, played: 3 } })).toEqual([2, 1]);
  });

  it('depends on what counts', () => {
    expect(findHintSeats({ ...single, scoring: 'wins' })).toEqual([2]);
    expect(findHintSeats({ ...series, scoring: 'wins' })).toEqual([2, 0]);
  });

  it('is nobody while everyone is level, as at the start of a series', () => {
    const level = [0, 1].map((seat) => createScore(seat, [0, 0], [0, 0]));
    expect(findHintSeats({ ...single, scores: level })).toEqual([]);
    expect(findHintSeats({ ...single, gameCount: 3 })).toEqual([]);
    expect(findHintSeats({ ...single, scores: [] })).toEqual([]);
  });
});

describe('who gets help in a Party series', () => {
  const series = {
    ...{ mode: 'party' as const, hasCatchUp: true, scoring: 'points' as const },
    ...{ scores, series: { length: 3, played: 1 } },
  };

  it('is whoever is last in it, in order of their seats', () => {
    expect(findTrailing(series)).toEqual([0]);
    const two = [...scores, createScore(3, [1, 0], [9, 9])].reverse();
    expect(findTrailing({ ...series, scores: two })).toEqual([0, 3]);
    expect(findTrailing({ ...series, scoring: 'wins' })).toEqual([0]);
  });

  it('is nobody without the option, a series or a difference', () => {
    const level = [0, 1].map((seat) => createScore(seat, [2, 1], [3, seat]));
    for (const change of [
      { mode: 'classic' as const },
      { hasCatchUp: false },
      { series: null },
      { series: { length: 3, played: 3 } },
      { scores: level },
      { scores: [] },
    ]) {
      expect(findTrailing({ ...series, ...change })).toEqual([]);
    }
  });
});
