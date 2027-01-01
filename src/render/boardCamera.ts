import * as THREE from 'three';
import type { Position } from '../game/types';
import { BOARD_WORLD_SIZE } from './boardLayout';
import type { BoardLayout } from './boardLayout';

/** How far away the camera is, in world units. Closer makes the cubes look deeper. */
const DISTANCE = 13;
/**
 * How far the view leans back from straight above. More would show the cubes better, but
 * make the far cells small and hide which cube a ball is in.
 */
const TILT = THREE.MathUtils.degToRad(12);

/** An area in pixels, and the part of it along each side that should stay clear of the board. */
export interface Viewport {
  width: number;
  height: number;
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Looks at the board, and finds what is under a point on the screen. */
export class BoardCamera {
  readonly camera = new THREE.PerspectiveCamera();
  private readonly raycaster = new THREE.Raycaster();

  /**
   * Fits the whole board inside the clear area, as large as possible. The camera stays
   * where it is and only zooms, so the cubes look equally deep on every screen.
   */
  fit(layout: BoardLayout, { width, height, top, right, bottom, left }: Viewport) {
    const { camera } = this;
    camera.position.set(0, Math.cos(TILT), Math.sin(TILT)).multiplyScalar(DISTANCE);
    camera.up.set(0, 0, -1);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();

    // Where the corners appear on a plane one unit in front of the camera.
    const bounds = new THREE.Box2();
    for (const corner of getCorners(getBox(layout))) {
      corner.applyMatrix4(camera.matrixWorldInverse);
      bounds.expandByPoint(new THREE.Vector2(corner.x, corner.y).divideScalar(-corner.z));
    }
    const size = bounds.getSize(new THREE.Vector2());
    const center = bounds.getCenter(new THREE.Vector2());
    const unitsPerPixel = Math.max(
      size.x / Math.max(1, width - left - right),
      size.y / Math.max(1, height - top - bottom),
    );
    const centerX = (left + width - right) / 2;
    const centerY = (top + height - bottom) / 2;
    const { near, far } = camera;
    camera.projectionMatrix.makePerspective(
      near * (center.x - centerX * unitsPerPixel),
      near * (center.x + (width - centerX) * unitsPerPixel),
      near * (center.y + centerY * unitsPerPixel),
      near * (center.y - (height - centerY) * unitsPerPixel),
      near,
      far,
    );
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }

  /** Finds the cell at a point whose coordinates run from -1 to 1, with y pointing up. */
  pickCell(layout: BoardLayout, point: THREE.Vector2): Position | null {
    this.raycaster.setFromCamera(point, this.camera);
    const { ray } = this.raycaster;
    if (!ray.intersectsBox(getBox(layout))) return null;
    // Go by the height of the balls, since those are what people aim at.
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -layout.cellSize / 2);
    const target = ray.intersectPlane(plane, new THREE.Vector3());
    return target && layout.toNearestCell(target);
  }
}

function getBox({ cellSize }: BoardLayout): THREE.Box3 {
  const half = BOARD_WORLD_SIZE / 2;
  return new THREE.Box3(
    new THREE.Vector3(-half, 0, -half),
    new THREE.Vector3(half, cellSize, half),
  );
}

function getCorners({ min, max }: THREE.Box3): THREE.Vector3[] {
  return [min.x, max.x].flatMap((x) =>
    [min.y, max.y].flatMap((y) => [min.z, max.z].map((z) => new THREE.Vector3(x, y, z))),
  );
}
