import type { Position } from '../game/types';

/** Side length of the board in world units, whatever its cell count. */
export const BOARD_WORLD_SIZE = 8;

export interface WorldPoint {
  x: number;
  /** Height above the floor of the cubes. */
  y: number;
  z: number;
}

/** Maps between board cells, each a cube, and world space. The board is centred on the origin. */
export class BoardLayout {
  readonly cellSize: number;
  readonly ballRadius: number;

  constructor(readonly size: number) {
    this.cellSize = BOARD_WORLD_SIZE / size;
    this.ballRadius = this.cellSize * 0.21;
  }

  /** The centre of a cell. */
  toWorld({ x, y }: Position): WorldPoint {
    const offset = (this.size - 1) / 2;
    return {
      x: (x - offset) * this.cellSize,
      y: this.cellSize / 2,
      z: (y - offset) * this.cellSize,
    };
  }

  /** The cell a point is in, or the closest one if it is beside the board. */
  toNearestCell({ x, z }: { x: number; z: number }): Position {
    const toIndex = (value: number) =>
      Math.min(this.size - 1, Math.max(0, Math.floor(value / this.cellSize + this.size / 2)));
    return { x: toIndex(x), y: toIndex(z) };
  }

  /** Offset of ball `index` of `count` from its cell centre, with the cluster turned by `angle`. */
  ballOffset(index: number, count: number, angle: number): WorldPoint {
    if (count <= 1) return { x: 0, y: 0, z: 0 };
    const radius = this.ballRadius * (count === 2 ? 0.95 : 1.15);
    const theta = angle + (index / count) * Math.PI * 2;
    const x = Math.cos(theta) * radius;
    // Leaning the circle a little shows its depth, and still leaves room inside the cube.
    return { x, y: x * 0.5, z: Math.sin(theta) * radius };
  }
}
