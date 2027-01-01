import { getCellAcrossCut, hasCell } from './shapes';
import type { BoardShape } from './shapes';
import type { Board, Cell, Position, Special } from './types';

const DIRECTIONS = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
] as const;

export function createBoard(size: number, shape: BoardShape = 'square'): Board {
  const cells = Array.from({ length: size }, (_, y) =>
    Array.from({ length: size }, (_, x) =>
      hasCell(shape, size, { x, y }) ? { owner: null, count: 0 } : null,
    ),
  );
  return { size, shape, cells };
}

export function cloneBoard(board: Board): Board {
  return mapCells(board, (cell) => ({ ...cell }));
}

/** An empty board of the same size and shape. */
export function clearBoard(board: Board): Board {
  return mapCells(board, () => ({ owner: null, count: 0 }));
}

function mapCells(board: Board, change: (cell: Cell) => Cell): Board {
  return { ...board, cells: board.cells.map((row) => row.map((cell) => cell && change(cell))) };
}

/** Returns null outside the board and in its gaps. */
export function getCell(board: Board, { x, y }: Position): Cell | null {
  return board.cells[y]?.[x] ?? null;
}

/** Every cell, without the gaps. */
export function getCells(board: Board): Cell[] {
  return board.cells.flat().filter((cell) => cell !== null);
}

export function getNeighbors(board: Board, { x, y }: Position): Position[] {
  const neighbors = DIRECTIONS.map(([dx, dy]) => ({ x: x + dx, y: y + dy })).filter(
    (position) => getCell(board, position) !== null,
  );
  const acrossCut = getCellAcrossCut(board.shape, board.size, { x, y });
  return acrossCut ? [...neighbors, acrossCut] : neighbors;
}

/** What special cells add to the number of balls they need. */
const EXTRA_BALLS = { unstable: -1, sturdy: 1, block: 0 };

export function getExtraBalls(special: Special | undefined): number {
  return special ? EXTRA_BALLS[special.kind] : 0;
}

/**
 * The ball count at which a cell explodes: one ball per neighbour. On a square board that
 * is 2 in a corner, 3 on an edge and 4 elsewhere. A cell at rest holds fewer, unless it has
 * just become or stopped being special.
 */
export function getCriticalMass(board: Board, position: Position): number {
  const extra = getExtraBalls(getCell(board, position)?.special);
  return getNeighbors(board, position).length + extra;
}

/** Where every cell is, row by row. */
export function allPositions(board: Board): Position[] {
  return board.cells.flatMap((row, y) =>
    row.flatMap((cell, x) => (cell === null ? [] : [{ x, y }])),
  );
}

export function isSame(a: Position, b: Position): boolean {
  return a.x === b.x && a.y === b.y;
}

/** Players may add to an empty cell or to one they already own, but not to a block. */
export function canPlace(board: Board, position: Position, playerId: number): boolean {
  const cell = getCell(board, position);
  if (cell === null || cell.special?.kind === 'block') return false;
  return cell.owner === null || cell.owner === playerId;
}

export function getValidMoves(board: Board, playerId: number): Position[] {
  return allPositions(board).filter((position) => canPlace(board, position, playerId));
}

export function countBalls(board: Board, playerId: number): number {
  return getCells(board).reduce(
    (total, cell) => (cell.owner === playerId ? total + cell.count : total),
    0,
  );
}
