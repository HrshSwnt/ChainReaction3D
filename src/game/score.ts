import type { Feats } from './awards';
import { isAlive, playAction } from './engine';
import type { Action, GameState } from './types';

/** What decides who is ahead: a point for each player outlasted, or only the games won. */
export const SCORINGS = ['points', 'wins'] as const;
export type Scoring = (typeof SCORINGS)[number];

/** Both are always kept, so that the scoring can change at any time. */
export interface Tally {
  points: number;
  wins: number;
}

/** How one player has been doing over several games. */
export interface Score {
  name: string;
  isAI: boolean;
  /** In the last game, or null if they were not in it. */
  game: Tally | null;
  /** Since the series began. */
  series: Tally;
  /** Since the room opened, or the score was cleared. */
  room: Tally;
  /** How many series they have won. */
  trophies: number;
  /** Since the series began. */
  feats: Feats;
}

export function createTally(): Tally {
  return { points: 0, wins: 0 };
}

/**
 * Works out what each player gets for a finished game: one point for everyone who was out
 * before them. Players who go out in the same reaction get the same.
 */
export function scoreGame(start: GameState, actions: readonly Action[]): Tally[] {
  const tallies = start.players.map(createTally);
  let state = start;
  let wasAlive = start.players.map(() => true);
  for (const action of actions) {
    state = playAction(state, action)!.state;
    const alive = start.players.map(({ id }) => wasAlive[id] && isAlive(state, id));
    const outBefore = wasAlive.filter((isIn) => !isIn).length;
    wasAlive.forEach((isIn, id) => {
      if (isIn && !alive[id]) tallies[id].points = outBefore;
    });
    wasAlive = alive;
  }
  tallies[state.winnerId!] = { points: start.players.length - 1, wins: 1 };
  return tallies;
}

/** For sorting, best first. With equal points, whoever won more games is ahead. */
export function compareTallies(a: Tally, b: Tally, scoring: Scoring): number {
  return b[scoring] - a[scoring] || b.wins - a.wins;
}

/** Everyone in first place, or nobody if no points were given. */
export function getLeaders<T extends Score>(
  scores: readonly T[],
  period: 'series' | 'room',
  scoring: Scoring,
): T[] {
  const [best] = scores.map((score) => score[period]).sort((a, b) => compareTallies(a, b, scoring));
  if (!best || best[scoring] === 0) return [];
  return scores.filter((score) => compareTallies(score[period], best, scoring) === 0);
}
