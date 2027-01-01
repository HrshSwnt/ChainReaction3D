export interface GameSettings {
  boardSize: number;
  playerCount: number;
  aiCount: number;
  /** One per seat, including seats beyond `playerCount` that are not in use. */
  playerNames: string[];
  amoledMode: boolean;
  tapToConfirm: boolean;
  /** Whether the AI moves for anyone who takes longer than `TURN_SECONDS`. */
  turnTimer: boolean;
  soundEnabled: boolean;
}

export const BOARD_SIZES = [5, 7, 9, 11];
export const PLAYER_COUNTS = [2, 3, 4, 5, 6];
export const AI_COUNTS = [0, 1, 2, 3, 4, 5, 6];

export const TURN_SECONDS = 30;

export const DEFAULT_SETTINGS: Readonly<GameSettings> = {
  boardSize: 7,
  playerCount: 3,
  aiCount: 0,
  playerNames: [],
  amoledMode: false,
  tapToConfirm: false,
  turnTimer: true,
  soundEnabled: true,
};
