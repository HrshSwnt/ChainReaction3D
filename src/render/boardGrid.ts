import * as THREE from 'three';
import type { Position } from '../game/types';
import type { Theme } from '../theme';
import { BOARD_WORLD_SIZE } from './boardLayout';
import type { BoardLayout } from './boardLayout';

/** The far edges are fainter, so that it is clear which side of a cube is open. */
const DEPTH_OPACITY = 0.5;
/** Tinted walls and floors make the lines read as cubes. */
const FLOOR_OPACITY = 0.1;
const WALL_OPACITY = 0.16;
/** How strongly a marked floor shows. Dark tints on a light board are much harder to see. */
const MARKED_FLOOR = { dark: 0.12, light: 0.35 };

/** Draws the board as one layer of see-through cubes. */
export class BoardGrid {
  readonly group = new THREE.Group();
  private readonly rim = new THREE.LineSegments(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial(),
  );
  private readonly depths = new THREE.LineSegments(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ transparent: true, opacity: DEPTH_OPACITY }),
  );
  private readonly floor = new THREE.Mesh(
    new THREE.BufferGeometry(),
    createTint(FLOOR_OPACITY),
  );
  private readonly walls = new THREE.Mesh(new THREE.BufferGeometry(), createTint(WALL_OPACITY));

  constructor() {
    this.group.add(this.floor, this.walls, this.depths, this.rim);
  }

  setColor(color: string) {
    for (const { material } of [this.rim, this.depths, this.floor, this.walls]) {
      material.color.set(color);
    }
  }

  show({ positions, size, cellSize }: BoardLayout) {
    const half = BOARD_WORLD_SIZE / 2;
    /** The point where four cells meet, `x` and `y` cells from the far left corner. */
    const at = (x: number, y: number, height: number) =>
      new THREE.Vector3(x * cellSize - half, height, y * cellSize - half);

    // Cells share edges and corners. Drawing them twice would make them look brighter.
    const corners = new Map<number, [x: number, y: number]>();
    const sides = new Map<string, [x1: number, y1: number, x2: number, y2: number]>();
    for (const { x, y } of positions) {
      for (const corner of [[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]] as const) {
        corners.set(corner[1] * (size + 1) + corner[0], [...corner]);
      }
      for (const side of [
        [x, y, x + 1, y],
        [x, y + 1, x + 1, y + 1],
        [x, y, x, y + 1],
        [x + 1, y, x + 1, y + 1],
      ] as const) {
        sides.set(side.join(), [...side]);
      }
    }

    const layer = (height: number) =>
      [...sides.values()].flatMap(([x1, y1, x2, y2]) => [at(x1, y1, height), at(x2, y2, height)]);
    const uprights = [...corners.values()].flatMap(([x, y]) => [at(x, y, 0), at(x, y, cellSize)]);
    replacePoints(this.rim, layer(cellSize));
    replacePoints(this.depths, [...layer(0), ...uprights]);

    const walls = [...sides.values()].flatMap(([x1, y1, x2, y2]) =>
      toTriangles(at(x1, y1, 0), at(x2, y2, 0), at(x1, y1, cellSize), at(x2, y2, cellSize)),
    );
    const floor = positions.flatMap(({ x, y }) =>
      toTriangles(at(x, y, 0), at(x + 1, y, 0), at(x, y + 1, 0), at(x + 1, y + 1, 0)),
    );
    replacePoints(this.walls, walls);
    replacePoints(this.floor, floor);
  }
}

/** Marks one cube, by its edges and its floor. */
export class CellMarker {
  readonly group = new THREE.Group();
  private readonly edges: THREE.LineSegments<THREE.EdgesGeometry, THREE.LineBasicMaterial>;
  private readonly floor: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;

  constructor(private readonly opacity: number) {
    this.edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry()),
      new THREE.LineBasicMaterial({ transparent: true, opacity }),
    );
    this.floor = new THREE.Mesh(
      new THREE.PlaneGeometry().rotateX(-Math.PI / 2).translate(0, -0.5, 0),
      new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }),
    );
    this.group.add(this.edges, this.floor);
    this.group.visible = false;
  }

  setTheme({ text, isLight }: Theme) {
    this.edges.material.color.set(text);
    this.floor.material.color.set(text);
    this.floor.material.opacity = this.opacity * MARKED_FLOOR[isLight ? 'light' : 'dark'];
  }

  place(layout: BoardLayout, position: Position | null) {
    this.group.visible = position !== null;
    if (!position) return;
    this.group.position.copy(layout.toWorld(position));
    this.group.scale.setScalar(layout.cellSize);
  }
}

function createTint(opacity: number) {
  return new THREE.MeshBasicMaterial({
    transparent: true,
    opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/** Covers a rectangle, given its corners row by row. */
function toTriangles(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) {
  return [a, b, c, b, d, c];
}

function replacePoints(object: THREE.LineSegments | THREE.Mesh, points: THREE.Vector3[]) {
  object.geometry.dispose();
  object.geometry = new THREE.BufferGeometry().setFromPoints(points);
}
