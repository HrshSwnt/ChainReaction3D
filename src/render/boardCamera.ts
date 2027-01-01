import * as THREE from 'three';
import { createBoard } from '../game/board';
import type { Position } from '../game/types';
import { BOARD_WORLD_SIZE, BoardLayout } from './boardLayout';

/** How far away the camera is, in world units. Closer makes the cubes look deeper. */
const DISTANCE = 13;
/** Leaning further would hide balls behind each other, and make it hard to hit the right cube. */
const MAX_TILT = THREE.MathUtils.degToRad(60);
const MAX_ZOOM = 4;
const RADIANS_PER_PIXEL = 0.007;
/** How quickly the view goes back. Higher is faster. */
const RESET_SPEED = 9;

/** An area in pixels, and the part of it along each side that should stay clear of the board. */
export interface Viewport {
  width: number;
  height: number;
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** How the board is looked at. Angles are in radians, distances in pixels. */
interface View {
  /** How far the board is turned. */
  turn: number;
  /** How far the view leans back from straight above. */
  tilt: number;
  zoom: number;
  panX: number;
  panY: number;
}

/**
 * Leans back a little. More would show the cubes better, but make the far cells small
 * and hide which cube a ball is in.
 */
const DEFAULT_VIEW: Readonly<View> = {
  turn: 0,
  tilt: THREE.MathUtils.degToRad(12),
  zoom: 1,
  panX: 0,
  panY: 0,
};
const VIEW_KEYS = ['turn', 'tilt', 'zoom', 'panX', 'panY'] as const;

/** Looks at the board, and finds what is under a point on the screen. */
export class BoardCamera {
  readonly camera = new THREE.PerspectiveCamera();
  private readonly raycaster = new THREE.Raycaster();
  private layout = new BoardLayout(createBoard(1));
  private viewport: Viewport = { width: 1, height: 1, top: 0, right: 0, bottom: 0, left: 0 };
  private view: View = { ...DEFAULT_VIEW };
  private isResetting = false;

  /** Whether someone changed the view and has not asked to put it back. */
  get isMoved(): boolean {
    return !this.isResetting && VIEW_KEYS.some((key) => this.view[key] !== DEFAULT_VIEW[key]);
  }

  /** Fits the whole board inside the clear area, as large as possible. */
  fit(layout: BoardLayout, viewport: Viewport) {
    this.layout = layout;
    this.viewport = viewport;
    this.apply();
  }

  /** Turns the board as if dragging its near side. */
  rotate(dx: number, dy: number) {
    const { turn, tilt } = this.view;
    this.change({
      turn: turn + dx * RADIANS_PER_PIXEL,
      tilt: THREE.MathUtils.clamp(tilt - dy * RADIANS_PER_PIXEL, 0, MAX_TILT),
    });
  }

  pan(dx: number, dy: number) {
    this.change({ panX: this.view.panX + dx, panY: this.view.panY + dy });
  }

  /** Zooms in on a point, which stays where it is on the screen. */
  zoom(factor: number, x: number, y: number) {
    const { zoom, panX, panY } = this.view;
    const center = this.getClearCenter();
    const newZoom = THREE.MathUtils.clamp(zoom * factor, 1, MAX_ZOOM);
    const ratio = newZoom / zoom;
    this.change({
      zoom: newZoom,
      panX: (x - center.x) * (1 - ratio) + panX * ratio,
      panY: (y - center.y) * (1 - ratio) + panY * ratio,
    });
  }

  /** Puts the view back, gradually if `update` is called from then on. */
  reset({ animate }: { animate: boolean }) {
    // Go back the short way round.
    const turn = Math.atan2(Math.sin(this.view.turn), Math.cos(this.view.turn));
    this.view = animate ? { ...this.view, turn } : { ...DEFAULT_VIEW };
    this.isResetting = animate;
    this.apply();
  }

  /** Advances a reset by `dt` seconds. */
  update(dt: number) {
    if (!this.isResetting) return;
    const step = 1 - Math.exp(-dt * RESET_SPEED);
    let distance = 0;
    for (const key of VIEW_KEYS) {
      const change = (DEFAULT_VIEW[key] - this.view[key]) * step;
      this.view[key] += change;
      distance += Math.abs(DEFAULT_VIEW[key] - this.view[key]);
    }
    if (distance < 0.01) this.reset({ animate: false });
    else this.apply();
  }

  /** Finds the cell at a point given in pixels from the top left. */
  pickCell(x: number, y: number): Position | null {
    const { width, height } = this.viewport;
    const point = new THREE.Vector2((x / width) * 2 - 1, 1 - (y / height) * 2);
    this.raycaster.setFromCamera(point, this.camera);
    const { ray } = this.raycaster;
    // Go by the height of the balls, since those are what people aim at.
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -this.layout.cellSize / 2);
    const target = ray.intersectPlane(plane, new THREE.Vector3());
    if (!target) return null;

    // A point at the edge can miss every cell at that height and still be on a cube.
    const { positions, cellSize } = this.layout;
    const cubeSize = new THREE.Vector3().setScalar(cellSize);
    let closest: Position | null = null;
    let closestDistance = Infinity;
    for (const position of positions) {
      const center = new THREE.Vector3().copy(this.layout.toWorld(position));
      const distance = center.distanceToSquared(target);
      if (distance >= closestDistance) continue;
      if (!ray.intersectsBox(new THREE.Box3().setFromCenterAndSize(center, cubeSize))) continue;
      closest = position;
      closestDistance = distance;
    }
    return closest;
  }

  private change(view: Partial<View>) {
    this.isResetting = false;
    Object.assign(this.view, view);
    this.apply();
  }

  private getClearCenter() {
    const { width, height, top, right, bottom, left } = this.viewport;
    return { x: (left + width - right) / 2, y: (top + height - bottom) / 2 };
  }

  private apply() {
    const { camera, view } = this;
    const { width, height, top, right, bottom, left } = this.viewport;
    const clearWidth = Math.max(1, width - left - right);
    const clearHeight = Math.max(1, height - top - bottom);
    // Zoomed in, every part of the board can be reached, but it cannot be lost off screen.
    const limitX = ((view.zoom - 1) * clearWidth) / 2;
    const limitY = ((view.zoom - 1) * clearHeight) / 2;
    view.panX = THREE.MathUtils.clamp(view.panX, -limitX, limitX);
    view.panY = THREE.MathUtils.clamp(view.panY, -limitY, limitY);

    // Turning the board one way is the same as walking around it the other way.
    const back = new THREE.Vector3(-Math.sin(view.turn), 0, Math.cos(view.turn));
    camera.position
      .copy(back)
      .multiplyScalar(Math.sin(view.tilt))
      .setY(Math.cos(view.tilt))
      .multiplyScalar(DISTANCE);
    camera.up.copy(back).negate();
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();

    // The camera keeps its distance and only zooms, so the cubes look equally deep on every
    // screen. First find where the corners appear on a plane one unit in front of it.
    const bounds = new THREE.Box2();
    for (const corner of getCorners(getBox(this.layout))) {
      corner.applyMatrix4(camera.matrixWorldInverse);
      bounds.expandByPoint(new THREE.Vector2(corner.x, corner.y).divideScalar(-corner.z));
    }
    const size = bounds.getSize(new THREE.Vector2());
    const middle = bounds.getCenter(new THREE.Vector2());
    const unitsPerPixel = Math.max(size.x / clearWidth, size.y / clearHeight) / view.zoom;
    const clear = this.getClearCenter();
    const centerX = clear.x + view.panX;
    const centerY = clear.y + view.panY;
    const { near, far } = camera;
    camera.projectionMatrix.makePerspective(
      near * (middle.x - centerX * unitsPerPixel),
      near * (middle.x + (width - centerX) * unitsPerPixel),
      near * (middle.y + centerY * unitsPerPixel),
      near * (middle.y - (height - centerY) * unitsPerPixel),
      near,
      far,
    );
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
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
