import { chooseMove } from '../game/ai';
import type { Difficulty } from '../game/difficulty';
import { playAction } from '../game/engine';
import { chooseAction } from '../game/partyAI';
import { continueReaction } from '../game/reaction';
import type { Action, ActionResult, Board, GameState, Position, Wave } from '../game/types';

/** What the rules and AI players can be written in. They all do exactly the same. */
export const ENGINE_IDS = ['typescript', 'cpp', 'rust'] as const;
export type EngineId = (typeof ENGINE_IDS)[number];

export function isEngineId(value: unknown): value is EngineId {
  return ENGINE_IDS.includes(value as EngineId);
}

/** The work that an engine does for the game. None of it changes what it is given. */
export interface Engine {
  /** Returns null if the action is not allowed. */
  playAction(state: GameState, action: Action): ActionResult | null;
  /** What an AI player does next, or null if it cannot do anything. */
  chooseAction(state: GameState, random?: () => number, difficulty?: Difficulty): Action | null;
  /** The best cell for right now for `playerId`, who is normally the one to decide. */
  chooseMove(state: GameState, random?: () => number, playerId?: number): Position | null;
  /** The reaction that won a game, from where it was cut short. It may never end. */
  continueReaction(board: Board, winnerId: number): Iterable<Wave>;
}

export const typescriptEngine: Engine = { playAction, chooseAction, chooseMove, continueReaction };
