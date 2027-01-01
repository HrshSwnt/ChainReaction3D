import type { Position } from './types';

export type BoardShape =
  | 'square'
  | 'l'
  | 'ring'
  | 'cross'
  | 'diamond'
  | 'bridge'
  | 'fold'
  | 'corner';

export const BOARD_SHAPES: readonly BoardShape[] = [
  'square',
  'l',
  'ring',
  'cross',
  'diamond',
  'bridge',
  'fold',
  'corner',
];

/** A place in space, counted in cubes. `y` is the height. */
export interface Cube {
  x: number;
  y: number;
  z: number;
}

/** The sides of a board that can be played on, as the directions they face. */
const TOP: Cube = { x: 0, y: 1, z: 0 };
const FRONT: Cube = { x: 0, y: 0, z: 1 };
const RIGHT: Cube = { x: 1, y: 0, z: 0 };

/**
 * Whether a board has a cell at a position inside its square outline. `last` is the highest
 * coordinate. Every cell must have at least two neighbours, because with only one it would
 * explode on its first ball, and it must be possible to reach every cell from any other.
 */
const HAS_CELL: Record<BoardShape, (position: Position, last: number) => boolean> = {
  square: () => true,
  l: ({ x, y }, last) => x <= last / 2 || y >= last / 2,
  // Two cells wide, so a 7×7 board has a 3×3 hole.
  ring: (position, last) => distanceToEdge(position, last) < 2,
  cross: ({ x, y }, last) => {
    const notch = Math.floor((last + 1) / 3);
    const isInArm = (value: number) => value >= notch && value <= last - notch;
    return isInArm(x) || isInArm(y);
  },
  // The tips are three cells wide.
  diamond: ({ x, y }, last) => Math.abs(x - last / 2) + Math.abs(y - last / 2) <= last / 2 + 1,
  // Two sides, joined by a single row of cells.
  bridge: ({ x, y }, last) => {
    const width = Math.max(2, last / 2 - 1);
    return x < width || x > last - width || y === last / 2;
  },
  fold: () => true,
  // Three sides of a box, laid out flat with the top one at the top left. The edge between
  // the other two belongs to the right side, so the front has one column fewer.
  corner: ({ x, y }, last) => y <= last / 2 || x < last / 2,
};

/** `size` must be odd, so that there is a middle row and column. */
export function hasCell(shape: BoardShape, size: number, position: Position): boolean {
  return HAS_CELL[shape](position, size - 1);
}

/** Most boards are flat. The others are wrapped over the edges of a box. */
export function getSides(shape: BoardShape): readonly Cube[] {
  if (shape === 'fold') return [TOP, FRONT];
  return shape === 'corner' ? [TOP, FRONT, RIGHT] : [TOP];
}

/**
 * Where a cell is in space. Cubes along an edge of the box belong to both of its sides, so
 * neighbouring cells are always cubes that touch.
 */
export function getCube(shape: BoardShape, size: number, { x, y }: Position): Cube {
  const middle = (size - 1) / 2;
  const overRight = shape === 'corner' ? Math.max(0, x - middle) : 0;
  const overFront = getSides(shape).includes(FRONT) ? Math.max(0, y - middle) : 0;
  return { x: x - overRight, y: 0 - overRight - overFront, z: y - overFront };
}

/** The cell on the other side of the cut that is needed to lay a corner out flat, if any. */
export function getCellAcrossCut(
  shape: BoardShape,
  size: number,
  { x, y }: Position,
): Position | null {
  if (shape !== 'corner') return null;
  const middle = (size - 1) / 2;
  if (x === middle - 1 && y > middle) return { x: y, y: middle };
  if (y === middle && x > middle) return { x: middle - 1, y: x };
  return null;
}

function distanceToEdge({ x, y }: Position, last: number): number {
  return Math.min(x, y, last - x, last - y);
}
