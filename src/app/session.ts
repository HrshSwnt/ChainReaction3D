import { chooseMove } from '../game/ai';
import { canUndo, getCurrentPlayer } from '../game/engine';
import type { GameState, MoveResult, Position } from '../game/types';

/** Where the moves of one game come from, besides taps on this device. */
export interface GameSession {
  readonly online: boolean;
  /** The seat of the player using this device, or null when several people share it. */
  readonly you: number | null;
  /** Players who have lost their connection. */
  readonly away: ReadonlySet<number>;
  /** Whether the current player plays by tapping on this device. */
  isLocalTurn(state: GameState): boolean;
  /**
   * Resolves with the current player's move when it is not a local turn. May
   * never resolve once `signal` aborts.
   */
  nextMove(state: GameState, signal: AbortSignal): Promise<Position>;
  canUndo(state: GameState): boolean;
  /** Called for every move as soon as it is made, before it is animated. */
  movePlayed(result: MoveResult): void;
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
export const localSession: GameSession = {
  online: false,
  you: null,
  away: new Set(),
  isLocalTurn: (state) => !getCurrentPlayer(state).isAI,
  nextMove: (state) => thinkAndChoose(state),
  canUndo,
  movePlayed: () => {},
};
