import { allPositions } from '../game/board';
import type { Board, Position } from '../game/types';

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
  readonly size: number;
  /** Every cell. The board may have gaps. */
  readonly positions: readonly Position[];
  readonly cellSize: number;
  readonly ballRadius: number;

  constructor(board: Board) {
    this.size = board.size;
    this.positions = allPositions(board);
    this.cellSize = BOARD_WORLD_SIZE / board.size;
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
