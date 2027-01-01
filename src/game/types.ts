import type { BoardShape } from './shapes';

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
  shape: BoardShape;
  /** Indexed as cells[y][x]. Null where the board has a gap. */
  cells: (Cell | null)[][];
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

/**
 * What can be done with a turn: place a ball, miss the turn, or leave the next
 * player to place the ball.
 */
export type Action = Position | 'skip' | 'handOver';

export interface PlayedAction {
  action: Action;
  moverId: number;
}

export interface GameState {
  board: Board;
  players: Player[];
  /** Whose turn it is, and so whose ball is placed. */
  currentPlayerId: number;
  /** Who decides where: the current player, or the next one after a hand-over. */
  moverId: number;
  phase: 'playing' | 'gameover';
  /** Balls placed so far. */
  moves: Move[];
  /** Everything done so far. Replaying it from the start gives the same state. */
  actions: PlayedAction[];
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

export interface ActionResult {
  /** Null when no ball was placed. */
  move: MoveResult | null;
  state: GameState;
}
