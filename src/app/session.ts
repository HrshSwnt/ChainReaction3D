import { chooseMove } from '../game/ai';
import { canUndo, getMover } from '../game/engine';
import type { TimeUpRule } from '../game/timeUp';
import type { Action, GameState, Position } from '../game/types';

/** Where the moves of one game come from, besides taps on this device. */
export interface GameSession {
  readonly online: boolean;
  /** The seat of the player using this device, or null when several people share it. */
  readonly you: number | null;
  /** Players who have lost their connection. */
  readonly away: ReadonlySet<number>;
  readonly timeUp: TimeUpRule;
  /**
   * Called whenever a person has to move, for themselves or for someone else. Returns
   * when their time runs out, or null if there is no limit.
   */
  startTurn(state: GameState): number | null;
  /** Whether whoever has to move does so by tapping on this device. */
  isLocalTurn(state: GameState): boolean;
  /**
   * Resolves with what happens next when it is not a local turn. May never resolve
   * once `signal` aborts.
   */
  nextAction(state: GameState, signal: AbortSignal): Promise<Action>;
  canUndo(state: GameState): boolean;
  /** Called for every action as soon as it is taken, before it is animated. */
  actionPlayed(action: Action, before: GameState, after: GameState): void;
}

export const AI_THINK_MS = 500;

/** Waits long enough for people to follow, then picks a move for the current player. */
export async function thinkAndChoose(state: GameState): Promise<Position> {
  await new Promise((resolve) => setTimeout(resolve, AI_THINK_MS));
  const move = chooseMove(state);
  if (!move) throw new Error(`No legal move for player ${state.currentPlayerId}`);
  return move;
}

/** Everyone shares this device, playing against each other and the AI. */
export const createLocalSession = (turnSeconds: number, timeUp: TimeUpRule): GameSession => ({
  online: false,
  you: null,
  away: new Set(),
  timeUp,
  startTurn: () => (turnSeconds ? Date.now() + turnSeconds * 1000 : null),
  isLocalTurn: (state) => !getMover(state).isAI,
  nextAction: (state) => thinkAndChoose(state),
  canUndo,
  actionPlayed: () => {},
});
