import * as THREE from 'three';
import { allPositions } from '../game/board';
import { getCube, getSides } from '../game/shapes';
import type { BoardShape } from '../game/shapes';
import type { Board, Position } from '../game/types';

/**
 * Side length of a flat board in world units, whatever its cell count. Bent boards are about
 * as long from corner to corner, so that the camera sees them from the same distance.
 */
export const BOARD_WORLD_SIZE = 8;

/**
 * Maps board cells, each a cube, to world space. The board is centred on the origin, and a
 * flat one has its floor there.
 */
export class BoardLayout {
  readonly size: number;
  readonly shape: BoardShape;
  /** Every cell. The board may have gaps. */
  readonly positions: readonly Position[];
  readonly cellSize: number;
  readonly ballRadius: number;
  /** The directions in which the board can be played on. Flat boards only have a top. */
  readonly sides: readonly THREE.Vector3[];
  /** Where the corners of the cubes are, without repeats. */
  readonly corners: readonly THREE.Vector3[];
  /** In cubes, like the box around the board. */
  private readonly box = new THREE.Box3();

  /** Drawn as a plain grid seen from straight above, instead of as cubes. */
  readonly isFlat: boolean;

  /** Boards that bend cannot be flat, so they ignore `preferFlat`. */
  constructor(board: Board, preferFlat = false) {
    this.size = board.size;
    this.shape = board.shape;
    this.positions = allPositions(board);
    this.sides = getSides(board.shape).map(({ x, y, z }) => new THREE.Vector3(x, y, z));
    this.isFlat = preferFlat && this.sides.length === 1;
    for (const position of this.positions) this.box.expandByPoint(this.toCube(position));

    const { x, y, z } = this.box.getSize(new THREE.Vector3());
    this.cellSize = (BOARD_WORLD_SIZE * Math.SQRT2) / Math.hypot(x + 1, y, z + 1);
    this.ballRadius = this.cellSize * 0.21;
    this.corners = this.findCorners();
  }

  /** The centre of a cell. */
  toWorld(position: Position): THREE.Vector3 {
    return this.cubeToWorld(this.toCube(position));
  }

  /** The sides on which a cell can be seen. Those along an edge have more than one. */
  getOpenSides(position: Position): THREE.Vector3[] {
    const cube = this.toCube(position);
    return this.sides.filter((side) => cube.dot(side) === this.box.max.dot(side));
  }

  /** Straight away from the board at a cell. */
  getUp(position: Position): THREE.Vector3 {
    const up = new THREE.Vector3();
    for (const side of this.getOpenSides(position)) up.add(side);
    return up.normalize();
  }

  /**
   * Offset of ball `index` of `count` from its cell centre, with the cluster turned by `angle`.
   * This is for a cell that faces up.
   */
  ballOffset(index: number, count: number, angle: number): THREE.Vector3 {
    if (count <= 1) return new THREE.Vector3();
    const radius = this.ballRadius * (count === 2 ? 0.95 : 1.15);
    const theta = angle + (index / count) * Math.PI * 2;
    const x = Math.cos(theta) * radius;
    // Leaning the circle a little shows its depth, and still leaves room inside the cube.
    return new THREE.Vector3(x, x * 0.5, Math.sin(theta) * radius);
  }

  private toCube(position: Position): THREE.Vector3 {
    const { x, y, z } = getCube(this.shape, this.size, position);
    return new THREE.Vector3(x, y, z);
  }

  private cubeToWorld(cube: THREE.Vector3): THREE.Vector3 {
    const world = cube.sub(this.box.getCenter(new THREE.Vector3()));
    world.y += 0.5;
    return world.multiplyScalar(this.cellSize);
  }

  private findCorners(): THREE.Vector3[] {
    const corners = new Map<string, THREE.Vector3>();
    for (const position of this.positions) {
      for (const dx of [-0.5, 0.5]) {
        for (const dy of [-0.5, 0.5]) {
          for (const dz of [-0.5, 0.5]) {
            const corner = this.toCube(position).add(new THREE.Vector3(dx, dy, dz));
            corners.set(corner.toArray().join(), this.cubeToWorld(corner));
          }
        }
      }
    }
    return [...corners.values()];
  }
}
