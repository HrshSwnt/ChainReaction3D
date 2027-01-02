import { chooseMove } from './ai';
import { hasMoved } from './engine';
import type { Action, GameState } from './types';

/**
 * What happens to a player who runs out of time: the AI moves for them, they miss
 * their turn, or the next player makes the move.
 */
export type TimeUpRule = 'ai' | 'skip' | 'next';

export const TIME_UP_RULES: readonly TimeUpRule[] = ['ai', 'skip', 'next'];

/** What to do for whoever was meant to be moving. */
export function chooseTimeUpAction(
  state: GameState,
  rule: TimeUpRule,
  choose: typeof chooseMove = chooseMove,
): Action {
  const { currentPlayerId, moverId } = state;
  // If the next player runs out of time as well, the AI settles it.
  if (moverId === currentPlayerId) {
    if (rule === 'next') return 'handOver';
    // Without a first ball there would be nothing to keep them in the game.
    if (rule === 'skip' && hasMoved(state, currentPlayerId)) return 'skip';
  }
  return choose(state, Math.random, currentPlayerId)!;
}
