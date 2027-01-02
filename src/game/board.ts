import { getCellAcrossCut, hasCell } from './shapes';
import type { BoardShape } from './shapes';
import type { Board, Cell, Grid, Position, Special } from './types';

const DIRECTIONS = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
] as const;

/** By shape and size, because working them out takes longer than most things done with them. */
const knownGrids = new Map<string, Grid>();

export function createBoard(size: number, shape: BoardShape = 'square'): Board {
  const cells = Array.from({ length: size }, (_, y) =>
    Array.from({ length: size }, (_, x) =>
      hasCell(shape, size, { x, y }) ? { owner: null, count: 0 } : null,
    ),
  );
  const key = `${shape} ${size}`;
  let grid = knownGrids.get(key);
  if (!grid) knownGrids.set(key, (grid = findGrid(cells, shape)));
  return { size, shape, grid, cells };
}

/** Works out the grid of a board from where its gaps are. */
export function findGrid(cells: Board['cells'], shape: BoardShape): Grid {
  const hasCellAt = ({ x, y }: Position) => !!cells[y]?.[x];
  const findNeighbors = ({ x, y }: Position) => {
    if (!hasCellAt({ x, y })) return [];
    const neighbors = DIRECTIONS.map(([dx, dy]) => ({ x: x + dx, y: y + dy })).filter(hasCellAt);
    const acrossCut = getCellAcrossCut(shape, cells.length, { x, y });
    return acrossCut ? [...neighbors, acrossCut] : neighbors;
  };
  return {
    positions: cells.flatMap((row, y) => row.map((_, x) => ({ x, y }))).filter(hasCellAt),
    neighbors: cells.map((row, y) => row.map((_, x) => findNeighbors({ x, y }))),
  };
}

export function cloneBoard(board: Board): Board {
  return mapCells(board, copyCell);
}

/** Written out because the AI makes thousands of copies each turn. */
function copyCell({ owner, count, special }: Cell): Cell {
  return special ? { owner, count, special } : { owner, count };
}

/** An empty board of the same size and shape. */
export function clearBoard(board: Board): Board {
  return mapCells(board, () => ({ owner: null, count: 0 }));
}

function mapCells({ size, shape, grid, cells }: Board, change: (cell: Cell) => Cell): Board {
  return { size, shape, grid, cells: cells.map((row) => row.map((cell) => cell && change(cell))) };
}

/** Returns null outside the board and in its gaps. */
export function getCell(board: Board, { x, y }: Position): Cell | null {
  return board.cells[y]?.[x] ?? null;
}

/** Every cell, without the gaps. */
export function getCells({ grid, cells }: Board): Cell[] {
  return grid.positions.map(({ x, y }) => cells[y][x]!);
}

export function getNeighbors({ grid }: Board, { x, y }: Position): readonly Position[] {
  return grid.neighbors[y]?.[x] ?? [];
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
export function allPositions({ grid }: Board): readonly Position[] {
  return grid.positions;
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

export function countBalls({ grid, cells }: Board, playerId: number): number {
  let total = 0;
  for (const { x, y } of grid.positions) {
    const { owner, count } = cells[y][x]!;
    if (owner === playerId) total += count;
  }
  return total;
}

export function hasBalls({ grid, cells }: Board, playerId: number): boolean {
  return grid.positions.some(({ x, y }) => cells[y][x]!.owner === playerId);
}
