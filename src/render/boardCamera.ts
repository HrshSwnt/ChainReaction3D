import * as THREE from 'three';
import { createBoard } from '../game/board';
import type { Position } from '../game/types';
import { BoardLayout } from './boardLayout';

/** How far away the camera is, in world units. Closer makes the cubes look deeper. */
const DISTANCE = 13;
/** Parts of a bent board are much nearer than others, which should not make them look huge. */
const BENT_DISTANCE = 20;
/** From this far away, a plain grid looks the same everywhere. */
const FLAT_DISTANCE = 200;
/** Leaning further would hide balls behind each other, and make it hard to hit the right cube. */
const MAX_TILT = THREE.MathUtils.degToRad(60);
/**
 * How far every side of a bent board keeps facing us, from 0 (edge-on) to 1. Any less and its
 * cells would be too thin to tap.
 */
const MIN_FACING = 0.35;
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
const CUBES_TILT = THREE.MathUtils.degToRad(12);
/** From straight ahead, it is hard to see that a folded board is not flat. */
const FOLD_TURN = THREE.MathUtils.degToRad(25);
const VIEW_KEYS = ['turn', 'tilt', 'zoom', 'panX', 'panY'] as const;

/** Looks at the board, and finds what is under a point on the screen. */
export class BoardCamera {
  readonly camera = new THREE.PerspectiveCamera();
  private readonly raycaster = new THREE.Raycaster();
  private layout = new BoardLayout(createBoard(1));
  private viewport: Viewport = { width: 1, height: 1, top: 0, right: 0, bottom: 0, left: 0 };
  private defaultView = getDefaultView(this.layout);
  private view: View = { ...this.defaultView };
  private isResetting = false;

  /** Whether someone changed the view and has not asked to put it back. */
  get isMoved(): boolean {
    return !this.isResetting && VIEW_KEYS.some((key) => this.view[key] !== this.defaultView[key]);
  }

  /** How wide a cell in the middle of the board is on the screen, when not zoomed in. */
  get cellPixels(): number {
    const { cellSize } = this.layout;
    const { width, height } = this.viewport;
    const middle = new THREE.Box3().setFromPoints([...this.layout.corners]).getCenter(new THREE.Vector3());
    const project = (point: THREE.Vector3) => point.project(this.camera);
    const start = project(middle.clone());
    // On a bent board, some directions are seen from the side.
    const lengths = [0, 1, 2].map((axis) => {
      const end = project(middle.clone().setComponent(axis, middle.getComponent(axis) + cellSize));
      return Math.hypot((end.x - start.x) * width, (end.y - start.y) * height) / 2;
    });
    return Math.max(...lengths) / this.view.zoom;
  }

  /** Fits the whole board inside the clear area, as large as possible. */
  fit(layout: BoardLayout, viewport: Viewport) {
    const isNewShape = layout.shape !== this.layout.shape || layout.isFlat !== this.layout.isFlat;
    this.layout = layout;
    this.viewport = viewport;
    this.defaultView = getDefaultView(layout);
    if (isNewShape) this.reset({ animate: false });
    else this.apply();
  }

  /** Turns the board as if dragging its near side. A plain grid only slides, if zoomed in. */
  rotate(dx: number, dy: number) {
    if (this.layout.isFlat) {
      this.pan(dx, dy);
      return;
    }
    const turn = this.view.turn + dx * RADIANS_PER_PIXEL;
    const tilt = this.view.tilt - dy * RADIANS_PER_PIXEL;
    this.change(this.keepSidesInSight(turn, tilt));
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
    const extra = this.view.turn - this.defaultView.turn;
    const turn = this.defaultView.turn + Math.atan2(Math.sin(extra), Math.cos(extra));
    this.view = animate ? { ...this.view, turn } : { ...this.defaultView };
    this.isResetting = animate;
    this.apply();
  }

  /** Advances a reset by `dt` seconds. */
  update(dt: number) {
    if (!this.isResetting) return;
    const step = 1 - Math.exp(-dt * RESET_SPEED);
    let distance = 0;
    for (const key of VIEW_KEYS) {
      const change = (this.defaultView[key] - this.view[key]) * step;
      this.view[key] += change;
      distance += Math.abs(this.defaultView[key] - this.view[key]);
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
    const cubeSize = new THREE.Vector3().setScalar(this.layout.cellSize);
    const plane = new THREE.Plane();
    const target = new THREE.Vector3();
    let closest: Position | null = null;
    let closestDistance = Infinity;
    for (const position of this.layout.positions) {
      const center = this.layout.toWorld(position);
      for (const side of this.layout.getOpenSides(position)) {
        // Go by the depth of the balls, since those are what people aim at.
        plane.setFromNormalAndCoplanarPoint(side, center);
        if (!ray.intersectPlane(plane, target)) continue;
        const distance = center.distanceToSquared(target);
        if (distance >= closestDistance) continue;
        // The closest cell may still be far from a point beside the board or in a gap.
        if (!ray.intersectsBox(new THREE.Box3().setFromCenterAndSize(center, cubeSize))) continue;
        closest = position;
        closestDistance = distance;
      }
    }
    return closest;
  }

  private change(view: Partial<View>) {
    this.isResetting = false;
    Object.assign(this.view, view);
    this.apply();
  }

  /** Limits how the board is turned. On a bent board, nobody should lose track of a side. */
  private keepSidesInSight(turn: number, tilt: number) {
    const turns = getUprightSides(this.layout).map(getTurnTowards);
    if (turns.length === 0) return { turn, tilt: THREE.MathUtils.clamp(tilt, 0, MAX_TILT) };

    // Leaning back further shows more of the upright sides, which leaves more room to turn.
    const widest = (Math.max(...turns) - Math.min(...turns)) / 2;
    const minTilt = Math.asin(MIN_FACING / Math.cos(widest));
    const newTilt = THREE.MathUtils.clamp(tilt, minTilt, MAX_TILT);
    const reach = Math.acos(Math.min(1, MIN_FACING / Math.sin(newTilt)));
    const newTurn = THREE.MathUtils.clamp(
      turn,
      Math.max(...turns) - reach,
      Math.min(...turns) + reach,
    );
    return { turn: newTurn, tilt: newTilt };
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
    const distance = getDistance(this.layout);
    const back = new THREE.Vector3(-Math.sin(view.turn), 0, Math.cos(view.turn));
    camera.position
      .copy(back)
      .multiplyScalar(Math.sin(view.tilt))
      .setY(Math.cos(view.tilt))
      .multiplyScalar(distance);
    camera.up.copy(back).negate();
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();

    // The camera keeps its distance and only zooms, so the cubes look equally deep on every
    // screen. First find where the corners appear on a plane one unit in front of it.
    const bounds = new THREE.Box2();
    for (const corner of this.layout.corners) {
      const { x, y, z } = corner.clone().applyMatrix4(camera.matrixWorldInverse);
      bounds.expandByPoint(new THREE.Vector2(x, y).divideScalar(-z));
    }
    const size = bounds.getSize(new THREE.Vector2());
    const middle = bounds.getCenter(new THREE.Vector2());
    const unitsPerPixel = Math.max(size.x / clearWidth, size.y / clearHeight) / view.zoom;
    const clear = this.getClearCenter();
    const centerX = clear.x + view.panX;
    const centerY = clear.y + view.panY;
    // Close around the board, because a wide range cannot tell which of two balls is nearer.
    const near = distance / 2;
    const far = distance * 2;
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

/** Looks at most boards from (almost) straight above, and at bent ones from between their sides. */
function getDefaultView({ sides, isFlat }: BoardLayout): View {
  const view = { turn: 0, tilt: isFlat ? 0 : CUBES_TILT, zoom: 1, panX: 0, panY: 0 };
  if (sides.length === 1) return view;
  const middle = new THREE.Vector3();
  for (const side of sides) middle.add(side);
  return {
    ...view,
    turn: sides.length === 2 ? FOLD_TURN : getTurnTowards(middle),
    tilt: middle.angleTo(THREE.Object3D.DEFAULT_UP),
  };
}

function getDistance({ sides, isFlat }: BoardLayout): number {
  if (isFlat) return FLAT_DISTANCE;
  return sides.length > 1 ? BENT_DISTANCE : DISTANCE;
}

function getUprightSides({ sides }: BoardLayout): THREE.Vector3[] {
  return sides.filter((side) => side.y === 0);
}

/** How far to turn the board to look at it from a direction. */
function getTurnTowards({ x, z }: THREE.Vector3): number {
  return Math.atan2(-x, z);
}
