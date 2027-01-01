import type { Position } from '../game/types';

/** Side length of the board in world units, whatever its cell count. */
export const BOARD_WORLD_SIZE = 8;

export interface WorldPoint {
  x: number;
  z: number;
}

/** Maps between board cells and world space. The board is centred on the origin. */
export class BoardLayout {
  readonly cellSize: number;
  readonly ballRadius: number;

  constructor(readonly size: number) {
    this.cellSize = BOARD_WORLD_SIZE / size;
    this.ballRadius = this.cellSize * 0.21;
  }

  toWorld({ x, y }: Position): WorldPoint {
    const offset = (this.size - 1) / 2;
    return { x: (x - offset) * this.cellSize, z: (y - offset) * this.cellSize };
  }

  toCell(point: WorldPoint): Position | null {
    const x = Math.floor(point.x / this.cellSize + this.size / 2);
    const y = Math.floor(point.z / this.cellSize + this.size / 2);
    return x >= 0 && x < this.size && y >= 0 && y < this.size ? { x, y } : null;
  }

  /** Offset of ball `index` of `count` from its cell centre, with the cluster turned by `angle`. */
  ballOffset(index: number, count: number, angle: number): WorldPoint {
    if (count <= 1) return { x: 0, z: 0 };
    const radius = this.ballRadius * (count === 2 ? 0.95 : 1.15);
    const theta = angle + (index / count) * Math.PI * 2;
    return { x: Math.cos(theta) * radius, z: Math.sin(theta) * radius };
  }
}
