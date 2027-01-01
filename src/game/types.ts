export type PlayerColor = 'cyan' | 'magenta' | 'yellow' | 'green' | 'orange' | 'blue';

export interface Player {
  id: number;
  color: PlayerColor;
  isAI: boolean;
  name: string;
}

export interface Cell {
  x: number;
  y: number;
  owner: number | null; // player index, null = empty
  count: number; // number of balls on this cell
}

export interface BoardState {
  cells: (Cell | null)[][]; // 2D grid
  size: number;
}

export type GamePhase = 'setup' | 'playing' | 'animating' | 'gameover';

export interface GameState {
  board: BoardState;
  players: Player[];
  currentPlayerIndex: number;
  phase: GamePhase;
  moveHistory: MoveRecord[];
  winner: number | null;
  playersWhoHavePlayed: Set<number>;
}

export interface MoveRecord {
  x: number;
  y: number;
  playerId: number;
  capturedCells: { x: number; y: number }[];
}

export const PLAYER_COLORS: Record<PlayerColor, { hex: string; emissive: string; name: string }> = {
  cyan:    { hex: '#00e5ff', emissive: '#004d57', name: 'Cyan' },
  magenta: { hex: '#ff00ff', emissive: '#570057', name: 'Magenta' },
  yellow:  { hex: '#ffea00', emissive: '#575200', name: 'Yellow' },
  green:   { hex: '#00ff85', emissive: '#005730', name: 'Green' },
  orange:  { hex: '#ff9100', emissive: '#573200', name: 'Orange' },
  blue:    { hex: '#2979ff', emissive: '#001f57', name: 'Blue' },
};

export const COLOR_ORDER: PlayerColor[] = ['cyan', 'magenta', 'yellow', 'green', 'orange', 'blue'];