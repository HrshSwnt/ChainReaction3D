import { countBalls } from './board';
import type { Emote } from './emotes';
import { isAlive } from './engine';
import type { Action, GameState } from './types';

export interface AIEmote {
  playerId: number;
  emote: Emote;
}

/** Gaining or losing this many balls in one move is worth a comment. */
const BIG_SWING = 4;
const REPLY_CHANCE = 0.75;

export const REPLIES: Record<Emote, Emote[]> = {
  laugh: ['angry', 'cool'],
  cool: ['laugh', 'wow'],
  wow: ['cool', 'laugh'],
  cry: ['laugh', 'cry'],
  angry: ['laugh', 'cool'],
  clap: ['thanks', 'cool'],
  luck: ['luck', 'thanks'],
  nice: ['thanks', 'cool'],
  played: ['played', 'thanks'],
  thanks: ['cool', 'laugh'],
  oops: ['laugh', 'thanks'],
  hurry: ['cool', 'angry'],
};

/** What an AI player says as the game begins, if anything. */
export function greet(state: GameState, random: () => number): AIEmote | null {
  return maybe(pick(livingAIs(state), random), ['luck', 'cool'], 0.6, random);
}

/** How an AI player answers someone else's emote, if at all. */
export function replyTo(
  state: GameState,
  senderId: number,
  emote: Emote,
  random: () => number,
): AIEmote | null {
  const others = livingAIs(state).filter((id) => id !== senderId);
  return maybe(pick(others, random), REPLIES[emote], REPLY_CHANCE, random);
}

/** What an AI player says about what just happened, if anything. */
export function reactTo(
  action: Action,
  before: GameState,
  after: GameState,
  random: () => number,
): AIEmote | null {
  const ais = livingAIs(before);
  if (ais.length === 0) return null;
  const isAI = (id: number) => before.players[id].isAI;

  if (action === 'skip') return maybe(pick(ais, random), ['laugh', 'hurry'], 0.4, random);
  if (action === 'handOver') {
    return isAI(after.moverId) ? maybe(after.moverId, ['thanks', 'laugh'], 0.8, random) : null;
  }

  const out = ais.find((id) => !isAlive(after, id));
  const { winnerId } = after;
  if (winnerId !== null && isAI(winnerId)) {
    return maybe(winnerId, ['cool', 'laugh', 'played'], 0.9, random);
  }
  if (out !== undefined) return maybe(out, ['cry', 'angry', 'played'], 0.9, random);

  // Given someone else's turn, and glad of it.
  if (before.moverId !== before.currentPlayerId && isAI(before.moverId)) {
    return maybe(before.moverId, ['laugh', 'cool'], 0.5, random);
  }
  const gain = (id: number) => countBalls(after.board, id) - countBalls(before.board, id);
  const hurt = ais.reduce((worst, id) => (gain(id) < gain(worst) ? id : worst));
  if (gain(hurt) <= -BIG_SWING) {
    return maybe(hurt, ['angry', 'wow', 'cry', 'nice', 'oops'], 0.6, random);
  }
  const mover = before.moverId;
  if (isAI(mover) && gain(mover) > BIG_SWING) return maybe(mover, ['laugh', 'cool'], 0.4, random);
  return null;
}

function livingAIs(state: GameState): number[] {
  return state.players.filter(({ id, isAI }) => isAI && isAlive(state, id)).map(({ id }) => id);
}

function maybe(
  playerId: number | undefined,
  emotes: Emote[],
  chance: number,
  random: () => number,
): AIEmote | null {
  if (playerId === undefined || random() >= chance) return null;
  return { playerId, emote: pick(emotes, random)! };
}

function pick<T>(options: readonly T[], random: () => number): T | undefined {
  return options[Math.floor(random() * options.length)];
}
