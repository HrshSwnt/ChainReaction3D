import type { Difficulty } from '../game/difficulty';
import type { BoardShape } from '../game/shapes';
import type { TimeUpRule } from '../game/timeUp';
import type { ZoneChoice } from '../game/types';

/** Classic has no luck. Party adds power-ups, crates, zones and special cells. */
export const GAME_MODES = ['classic', 'party'] as const;
export type GameMode = (typeof GAME_MODES)[number];

export interface GameSettings {
  mode: GameMode;
  /** In Party games, whether others only see how many power-ups someone has saved. */
  hidePowerUps: boolean;
  /** In Party games, what happens to a part of the board from time to time. */
  zones: ZoneChoice;
  /** In Party games, whether random cells change for a while from time to time. */
  hasSpecialCells: boolean;
  boardSize: number;
  boardShape: BoardShape;
  playerCount: number;
  aiCount: number;
  /** How well every AI player plays. */
  difficulty: Difficulty;
  /** One per seat, including seats beyond `playerCount` that are not in use. */
  playerNames: string[];
  tapToConfirm: boolean;
  /** One of `TURN_LENGTHS`. */
  turnSeconds: number;
  timeUp: TimeUpRule;
  soundEnabled: boolean;
}

export const BOARD_SIZES = [5, 7, 9, 11];
export const PLAYER_COUNTS = [2, 3, 4, 5, 6];
export const AI_COUNTS = [0, 1, 2, 3, 4, 5, 6];

/** In seconds. 0 means no limit. */
export const TURN_LENGTHS = [0, 15, 30, 60, 90];

/** How many games an online room can play back to back. 1 is not a series. */
export const SERIES_LENGTHS = [1, 3, 5, 7, 10];

export const DEFAULT_SETTINGS: Readonly<GameSettings> = {
  mode: 'classic',
  hidePowerUps: false,
  zones: 'mixed',
  hasSpecialCells: true,
  boardSize: 7,
  boardShape: 'square',
  playerCount: 3,
  aiCount: 0,
  difficulty: 'medium',
  playerNames: [],
  tapToConfirm: false,
  turnSeconds: 30,
  timeUp: 'ai',
  soundEnabled: true,
};
