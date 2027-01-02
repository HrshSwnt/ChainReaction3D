import type { Difficulty } from '../game/difficulty';
import type { Scoring } from '../game/score';
import type { BoardShape } from '../game/shapes';
import type { TimeUpRule } from '../game/timeUp';
import type { PartyOptions, StackSize, UseLimit, ZoneChoice } from '../game/types';
import type { Surprise } from '../match/surprise';

/** Classic has no luck. Party adds power-ups, crates, zones and special cells. */
export const GAME_MODES = ['classic', 'party'] as const;
export type GameMode = (typeof GAME_MODES)[number];

/** What can be chosen for the next game, or the next series, on one device and in a room alike. */
export interface GameOptions {
  mode: GameMode;
  /** In Party games, whether others only see how many power-ups someone has saved. */
  hidePowerUps: boolean;
  /** In Party games, whether crates with power-ups land from time to time. */
  hasCrates: boolean;
  /** In Party games, what happens to a part of the board from time to time. */
  zones: ZoneChoice;
  /** In Party games, whether random cells change for a while from time to time. */
  hasSpecialCells: boolean;
  /** In Party games, how many power-ups someone can save. */
  stackSize: StackSize;
  /** In Party games, how many power-ups someone can use per turn, which is never more than fit. */
  usesPerTurn: UseLimit;
  /** In Party games, whether those far behind get help. In the menu, this is rubber-banding. */
  hasCatchUp: boolean;
  boardSize: number;
  boardShape: BoardShape;
  aiCount: number;
  /** How well every AI player plays. */
  difficulty: Difficulty;
  /** One of `TURN_LENGTHS`. */
  turnSeconds: number;
  timeUp: TimeUpRule;
  /** How often each player can be shown a good move per game. */
  hintLimit: HintLimit;
  /** Whether only those who are behind in the score get them. */
  hintsFor: HintsFor;
  /** One of `SERIES_LENGTHS`. */
  gameCount: number;
  /** Only matters in a series. The first game is always what was chosen. */
  surprise: Surprise;
  /** In a room, whether everyone votes on each game. Then `surprise` does not matter. */
  hasVotes: boolean;
  scoring: Scoring;
}

/** Everything that is set on this device. */
export interface GameSettings extends GameOptions {
  /** How many share this device, including AI players. */
  playerCount: number;
  /** One per player, including those beyond `playerCount` who are not in use. AI players are last. */
  playerNames: string[];
  /** Who sits where: indexes of everyone in `playerNames`, in the order of their turns. */
  order: readonly number[];
  tapToConfirm: boolean;
  soundEnabled: boolean;
  musicEnabled: boolean;
}

export const BOARD_SIZES = [5, 7, 9, 11];
export const PLAYER_COUNTS = [2, 3, 4, 5, 6];
export const AI_COUNTS = [0, 1, 2, 3, 4, 5, 6];

/** In seconds. 0 means no limit. */
export const TURN_LENGTHS = [0, 15, 30, 60, 90];

/** 0 means that there are no hints. */
export const HINT_LIMITS = [0, 2, 3, 5, 'unlimited'] as const;
export type HintLimit = (typeof HINT_LIMITS)[number];
export const HINTS_FOR = ['all', 'behind'] as const;
export type HintsFor = (typeof HINTS_FOR)[number];

/** How many games can be played back to back. 1 is not a series. */
export const SERIES_LENGTHS = [1, 3, 5, 7, 10];

export const DEFAULT_SETTINGS: Readonly<GameSettings> = {
  mode: 'classic',
  hidePowerUps: false,
  hasCrates: true,
  zones: 'mixed',
  hasSpecialCells: true,
  stackSize: 2,
  usesPerTurn: 1,
  hasCatchUp: false,
  boardSize: 7,
  boardShape: 'square',
  playerCount: 3,
  aiCount: 0,
  difficulty: 'medium',
  playerNames: [],
  order: [0, 1, 2, 3, 4, 5],
  tapToConfirm: false,
  turnSeconds: 30,
  timeUp: 'next',
  hintLimit: 0,
  hintsFor: 'all',
  gameCount: 1,
  surprise: 'none',
  hasVotes: false,
  scoring: 'points',
  soundEnabled: true,
  musicEnabled: true,
};

/** What the host of a Party game decides about its rules. Luck and who is last in a series do the rest. */
type PartyRules = Omit<PartyOptions, 'seed' | 'trailing'>;

export function pickPartyRules({
  hasCrates,
  zones,
  hasSpecialCells,
  stackSize,
  usesPerTurn,
  hasCatchUp,
}: PartyRules): PartyRules {
  return { hasCrates, zones, hasSpecialCells, stackSize, usesPerTurn, hasCatchUp };
}

/** Takes the options out of something that has more in it. */
export function pickOptions(options: GameOptions): GameOptions {
  const {
    mode,
    hidePowerUps,
    boardSize,
    boardShape,
    aiCount,
    difficulty,
    turnSeconds,
    timeUp,
    hintLimit,
    hintsFor,
    gameCount,
    surprise,
    hasVotes,
    scoring,
  } = options;
  const party = { hidePowerUps, ...pickPartyRules(options) };
  const board = { boardSize, boardShape };
  const timer = { turnSeconds, timeUp };
  const hints = { hintLimit, hintsFor };
  const series = { gameCount, surprise, hasVotes, scoring };
  return { mode, ...party, ...board, aiCount, difficulty, ...timer, ...hints, ...series };
}
