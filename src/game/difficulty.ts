import type { SearchLimits } from './search';

/** From weakest to strongest. */
export const DIFFICULTIES = ['veryEasy', 'easy', 'medium', 'hard', 'veryHard'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

interface Skill {
  /** The chance of noticing each possible move. */
  attention: number;
  /** Null to only compare what each move does right away. */
  search: SearchLimits | null;
}

export const SKILLS: Readonly<Record<Difficulty, Skill>> = {
  veryEasy: { attention: 0.04, search: null },
  easy: { attention: 0.25, search: null },
  medium: { attention: 1, search: null },
  hard: { attention: 1, search: { turns: 3, effort: 150_000 } },
  veryHard: { attention: 1, search: { turns: 6, effort: 150_000 } },
};

/** The options a player with this much attention sees. */
export function notice<T>(options: T[], attention: number, random: () => number): T[] {
  return attention < 1 ? options.filter(() => random() < attention) : options;
}
