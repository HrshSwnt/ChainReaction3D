export interface GameSettings {
  boardSize: number;
  playerCount: number;
  aiCount: number;
  amoledMode: boolean;
  tapToConfirm: boolean;
  soundEnabled: boolean;
}

export const BOARD_SIZES = [5, 7, 9, 11];
export const PLAYER_COUNTS = [2, 3, 4, 5, 6];
export const AI_COUNTS = [0, 1, 2, 3, 4, 5, 6];

export const DEFAULT_SETTINGS: Readonly<GameSettings> = {
  boardSize: 7,
  playerCount: 3,
  aiCount: 0,
  amoledMode: false,
  tapToConfirm: false,
  soundEnabled: true,
};
