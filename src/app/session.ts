import { chooseMove } from '../game/ai';
import { canUndo, getMover } from '../game/engine';
import type { Emote } from '../game/emotes';
import type { TimeUpRule } from '../game/timeUp';
import type { Action, GameState, Position } from '../game/types';
import { Gate } from './gate';

export interface Pause {
  /** Who paused the game, or null when everyone shares this device. */
  by: number | null;
  /** When it resumes by itself, or null if it does not. */
  endsAt: number | null;
  /** Whether this device may resume it. */
  canResume: boolean;
}

/** Where the moves of one game come from, besides taps on this device. */
export interface GameSession {
  readonly online: boolean;
  /** The seat of the player using this device, or null when several people share it. */
  readonly you: number | null;
  /** Players who have lost their connection. */
  readonly away: ReadonlySet<number>;
  /** Whether AI players live on this device, rather than on the host's. */
  readonly runsAI: boolean;
  readonly timeUp: TimeUpRule;
  /** Null while the game is running. */
  readonly pause: Pause | null;
  /** How many more times this device may pause the game. */
  readonly pausesLeft: number;
  /** Asks to pause or resume. Nothing happens if that is not allowed. */
  setPaused(paused: boolean): void;
  /**
   * Called whenever a person has to move, for themselves or for someone else. Returns
   * when their time runs out, or null if there is no limit.
   */
  startTurn(state: GameState): number | null;
  /** Whether whoever has to move does so by tapping on this device. */
  isLocalTurn(state: GameState): boolean;
  /**
   * Resolves with what happens next when it is not a local turn. AI players wait
   * for a pause to end. May never resolve once `signal` aborts.
   */
  nextAction(state: GameState, signal: AbortSignal): Promise<Action>;
  canUndo(state: GameState): boolean;
  /** Called for every action as soon as it is taken, before it is animated. */
  actionPlayed(action: Action, before: GameState, after: GameState): void;
  /** Tells the other devices what the person here, or an AI player, said. */
  sendEmote(playerId: number, emote: Emote): void;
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
export function createLocalSession(turnSeconds: number, timeUp: TimeUpRule): GameSession {
  const gate = new Gate();
  let pause: Pause | null = null;
  return {
    online: false,
    you: null,
    away: new Set(),
    runsAI: true,
    timeUp,
    get pause() {
      return pause;
    },
    pausesLeft: Infinity,
    setPaused: (paused) => {
      pause = paused ? { by: null, endsAt: null, canResume: true } : null;
      gate.setClosed(paused);
    },
    startTurn: () => (turnSeconds ? Date.now() + turnSeconds * 1000 : null),
    isLocalTurn: (state) => !getMover(state).isAI,
    nextAction: async (state) => {
      const move = await thinkAndChoose(state);
      await gate.pass();
      return move;
    },
    canUndo,
    actionPlayed: () => {},
    sendEmote: () => {},
  };
}
