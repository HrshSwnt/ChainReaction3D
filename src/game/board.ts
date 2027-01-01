import type { Board, Cell, Position } from './types';

const DIRECTIONS = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
] as const;

export function createBoard(size: number): Board {
  const cells = Array.from({ length: size }, () =>
    Array.from({ length: size }, (): Cell => ({ owner: null, count: 0 })),
  );
  return { size, cells };
}

export function cloneBoard(board: Board): Board {
  return { size: board.size, cells: board.cells.map((row) => row.map((cell) => ({ ...cell }))) };
}

export function getCell(board: Board, { x, y }: Position): Cell | null {
  return board.cells[y]?.[x] ?? null;
}

export function getNeighbors(size: number, { x, y }: Position): Position[] {
  return DIRECTIONS.map(([dx, dy]) => ({ x: x + dx, y: y + dy })).filter(
    (p) => p.x >= 0 && p.x < size && p.y >= 0 && p.y < size,
  );
}

/**
 * The ball count at which a cell explodes: one ball per neighbour, so 2 in a
 * corner, 3 on an edge and 4 elsewhere. A cell at rest always holds fewer.
 */
export function getCriticalMass(size: number, position: Position): number {
  return getNeighbors(size, position).length;
}

export function allPositions(size: number): Position[] {
  return Array.from({ length: size * size }, (_, i) => ({ x: i % size, y: Math.floor(i / size) }));
}

/** Players may add to an empty cell or to one they already own. */
export function canPlace(board: Board, position: Position, playerId: number): boolean {
  const cell = getCell(board, position);
  return cell !== null && (cell.owner === null || cell.owner === playerId);
}

export function getValidMoves(board: Board, playerId: number): Position[] {
  return allPositions(board.size).filter((position) => canPlace(board, position, playerId));
}

export function countBalls(board: Board, playerId: number): number {
  return board.cells
    .flat()
    .reduce((total, cell) => (cell.owner === playerId ? total + cell.count : total), 0);
}
