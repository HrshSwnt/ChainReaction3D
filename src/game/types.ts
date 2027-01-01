export interface Position {
  x: number;
  y: number;
}

export interface Cell {
  /** Id of the player whose balls are here, or null when the cell is empty. */
  owner: number | null;
  count: number;
}

export interface Board {
  size: number;
  /** Indexed as cells[y][x]. */
  cells: Cell[][];
}

export interface Player {
  /** Also the player's index in GameState.players. */
  id: number;
  name: string;
  isAI: boolean;
}

export interface Move extends Position {
  playerId: number;
}

export interface GameState {
  board: Board;
  players: Player[];
  currentPlayerId: number;
  phase: 'playing' | 'gameover';
  moves: Move[];
  winnerId: number | null;
}

/** One cell bursting: a single ball travels from `from` to each cell in `to`. */
export interface Explosion {
  from: Position;
  to: Position[];
}

/** Explosions that happen at the same moment of a chain reaction. */
export interface Wave {
  explosions: Explosion[];
  /** Whether any opponent cell changed hands. */
  captured: boolean;
}

export interface MoveResult {
  move: Move;
  /** Empty when the move did not trigger an explosion. */
  waves: Wave[];
  state: GameState;
}
