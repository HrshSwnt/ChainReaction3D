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
    new THREE.PlaneGeometry(BOARD_WORLD_SIZE, BOARD_WORLD_SIZE).rotateX(-Math.PI / 2),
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

  show({ size, cellSize }: BoardLayout) {
    const half = BOARD_WORLD_SIZE / 2;
    const offsets = Array.from({ length: size + 1 }, (_, i) => -half + i * cellSize);
    const layer = (y: number) =>
      offsets.flatMap((offset) => [
        new THREE.Vector3(-half, y, offset),
        new THREE.Vector3(half, y, offset),
        new THREE.Vector3(offset, y, -half),
        new THREE.Vector3(offset, y, half),
      ]);
    const uprights = offsets.flatMap((x) =>
      offsets.flatMap((z) => [new THREE.Vector3(x, 0, z), new THREE.Vector3(x, cellSize, z)]),
    );
    replacePoints(this.rim, layer(cellSize));
    replacePoints(this.depths, [...layer(0), ...uprights]);
    // Two triangles for each wall, which runs the whole length of the board.
    const walls = offsets.flatMap((offset) =>
      [
        [new THREE.Vector3(-half, 0, offset), new THREE.Vector3(half, 0, offset)],
        [new THREE.Vector3(offset, 0, -half), new THREE.Vector3(offset, 0, half)],
      ].flatMap(([a, b]) => {
        const [c, d] = [a, b].map((point) => point.clone().setY(cellSize));
        return [a, b, c, b, d, c];
      }),
    );
    replacePoints(this.walls, walls);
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

function replacePoints(object: THREE.LineSegments | THREE.Mesh, points: THREE.Vector3[]) {
  object.geometry.dispose();
  object.geometry = new THREE.BufferGeometry().setFromPoints(points);
}
