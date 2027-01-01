import type { TimeUpRule } from '../game/timeUp';

export interface GameSettings {
  boardSize: number;
  playerCount: number;
  aiCount: number;
  /** One per seat, including seats beyond `playerCount` that are not in use. */
  playerNames: string[];
  amoledMode: boolean;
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

export const DEFAULT_SETTINGS: Readonly<GameSettings> = {
  boardSize: 7,
  playerCount: 3,
  aiCount: 0,
  playerNames: [],
  amoledMode: false,
  tapToConfirm: false,
  turnSeconds: 30,
  timeUp: 'ai',
  soundEnabled: true,
};
