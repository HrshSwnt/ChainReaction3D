import { countBalls } from './board';
import { hasMoved, isAlive, playAction } from './engine';
import type { Action, GameState } from './types';

/** What a player did that could earn an award, over the games of a series. */
export interface Feats {
  /** The most cells that exploded in one reaction of theirs. */
  chain: number;
  /** How many opponent cells they took over. */
  captures: number;
  /**
   * The lowest percentage of the balls they ever held in a game that they still won, or null
   * if they never fell far behind in one.
   */
  comeback: number | null;
}

export const AWARDS = ['chain', 'captures', 'comeback'] as const;
export type AwardKind = (typeof AWARDS)[number];

export interface Award<T> {
  kind: AwardKind;
  /** Several if they did equally well. */
  winners: T[];
  value: number;
}

/** Someone is far behind with less than this part of what everyone would have if all were equal. */
const FAR_BEHIND = 0.5;

export function createFeats(): Feats {
  return { chain: 0, captures: 0, comeback: null };
}

/** Plays a finished game again to see what each player did in it. */
export function findFeats(start: GameState, actions: readonly Action[]): Feats[] {
  const feats = start.players.map(createFeats);
  const lowest = start.players.map(() => Infinity);
  let state = start;
  for (const action of actions) {
    // The balls are the current player's, even if the next one decides where they go.
    const feat = feats[state.currentPlayerId];
    const { move, effect, state: after } = playAction(state, action)!;
    const waves = (move ?? effect)?.waves ?? [];
    const exploded = waves.reduce((sum, { explosions }) => sum + explosions.length, 0);
    feat.chain = Math.max(feat.chain, exploded);
    feat.captures += waves.reduce((sum, { captured }) => sum + captured, 0);
    if (effect?.action.use === 'steal') feat.captures++;
    state = after;

    // Before everyone has had a turn, the first few balls say nothing about who is ahead.
    if (!state.players.every(({ id }) => hasMoved(state, id))) continue;
    const alive = state.players.filter(({ id }) => isAlive(state, id));
    const total = alive.reduce((sum, { id }) => sum + countBalls(state.board, id), 0);
    for (const { id } of alive) {
      const share = countBalls(state.board, id) / total;
      if (share * alive.length < FAR_BEHIND) lowest[id] = Math.min(lowest[id], share);
    }
  }
  const { winnerId } = state;
  if (lowest[winnerId!] < 1) {
    feats[winnerId!].comeback = Math.max(1, Math.round(lowest[winnerId!] * 100));
  }
  return feats;
}

export function addFeats(a: Feats, b: Feats): Feats {
  const comebacks = [a.comeback, b.comeback].filter((comeback) => comeback !== null);
  return {
    chain: Math.max(a.chain, b.chain),
    captures: a.captures + b.captures,
    comeback: comebacks.length > 0 ? Math.min(...comebacks) : null,
  };
}

/** Who gets each award. Those that nobody earned are left out. */
export function getAwards<T extends { feats: Feats }>(players: readonly T[]): Award<T>[] {
  return AWARDS.flatMap((kind) => {
    const values = players.map(({ feats }) => feats[kind] || null).filter((value) => value !== null);
    if (values.length === 0) return [];
    const value = kind === 'comeback' ? Math.min(...values) : Math.max(...values);
    return [{ kind, value, winners: players.filter(({ feats }) => feats[kind] === value) }];
  });
}
