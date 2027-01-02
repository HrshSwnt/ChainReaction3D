import { decide } from '../engines/current';
import { canUndo, countHints, getMover } from '../game/engine';
import type { Difficulty } from '../game/difficulty';
import type { Emote } from '../game/emotes';
import type { TimeUpRule } from '../game/timeUp';
import type { Action, GameState } from '../game/types';
import { Gate } from './gate';
import type { GameOptions, HintLimit } from './settings';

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
  /** Whether others only see how many power-ups someone has saved. */
  readonly hidesPowerUps: boolean;
  /** How many hints each player can ask for. */
  readonly hintLimit: HintLimit;
  /** Who can ask for them, or null if everyone can. */
  readonly hintSeats: readonly number[] | null;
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
  /** Called when a power-up starts being shown, and when that is over. It takes no time off the turn. */
  setShowingPowerUp(isShowing: boolean): void;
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
  /** Called once the last move of the game has been shown. */
  gameEnded(state: GameState): void;
  /** Tells the other devices what the person here, or an AI player, said. */
  sendEmote(playerId: number, emote: Emote): void;
}

export const AI_THINK_MS = 500;

/** How many more hints someone can ask for in this game. */
export function countHintsLeft(
  state: GameState,
  playerId: number,
  { hintLimit, hintSeats }: Pick<GameSession, 'hintLimit' | 'hintSeats'>,
): number {
  if (hintSeats && !hintSeats.includes(playerId)) return 0;
  return hintLimit === 'unlimited'
    ? Infinity
    : Math.max(0, hintLimit - countHints(state, playerId));
}

/** Decides what the AI player does next, and takes long enough for people to follow. */
export async function thinkAndChoose(state: GameState, difficulty: Difficulty): Promise<Action> {
  const pause = new Promise((resolve) => setTimeout(resolve, AI_THINK_MS));
  const [action] = await Promise.all([decide(state, difficulty), pause]);
  if (!action) throw new Error(`No legal move for player ${state.currentPlayerId}`);
  return action;
}

/** Everyone shares this device, playing against each other and the AI. */
export function createLocalSession(
  options: Pick<
    GameOptions,
    'turnSeconds' | 'timeUp' | 'hintLimit' | 'hidePowerUps' | 'difficulty'
  >,
  onGameEnded: (state: GameState) => void = () => {},
  hintSeats: readonly number[] | null = null,
): GameSession {
  const { turnSeconds, timeUp, hintLimit, hidePowerUps, difficulty } = options;
  const gate = new Gate();
  let pause: Pause | null = null;
  return {
    online: false,
    you: null,
    away: new Set(),
    runsAI: true,
    timeUp,
    hidesPowerUps: hidePowerUps,
    hintLimit,
    hintSeats,
    get pause() {
      return pause;
    },
    pausesLeft: Infinity,
    setPaused: (paused) => {
      pause = paused ? { by: null, endsAt: null, canResume: true } : null;
      gate.setClosed(paused);
    },
    startTurn: () => (turnSeconds ? Date.now() + turnSeconds * 1000 : null),
    setShowingPowerUp: () => {},
    isLocalTurn: (state) => !getMover(state).isAI,
    nextAction: async (state) => {
      const action = await thinkAndChoose(state, difficulty);
      await gate.pass();
      return action;
    },
    canUndo,
    actionPlayed: () => {},
    gameEnded: onGameEnded,
    sendEmote: () => {},
  };
}
