import type { Position } from './types';

export type BoardShape = 'square' | 'l' | 'ring' | 'cross' | 'diamond' | 'bridge';

export const BOARD_SHAPES: readonly BoardShape[] = [
  'square',
  'l',
  'ring',
  'cross',
  'diamond',
  'bridge',
];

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
};

/** `size` must be odd, so that there is a middle row and column. */
export function hasCell(shape: BoardShape, size: number, position: Position): boolean {
  return HAS_CELL[shape](position, size - 1);
}

function distanceToEdge({ x, y }: Position, last: number): number {
  return Math.min(x, y, last - x, last - y);
}
