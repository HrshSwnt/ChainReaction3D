import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { BoardView } from '../app/controller';
import type { Board, MoveResult, Position, Wave } from '../game/types';
import { prefersReducedMotion } from '../reducedMotion';
import { DEFAULT_THEME, THEMES } from '../theme';
import type { Theme } from '../theme';
import { BallLayer } from './ballLayer';
import { BOARD_WORLD_SIZE, BoardLayout } from './boardLayout';

/** Longest step fed to animations, so they resume smoothly after a hidden tab. */
const MAX_FRAME_SECONDS = 0.25;

const BACKDROP_PIXEL_RATIO = 0.5;
const getPixelRatio = () => Math.min(window.devicePixelRatio, 2);

/** Dark boards are lit softly because the balls glow. Without glow they need more light. */
const LIGHT = {
  dark: { key: 1.7, ambient: 0.35 },
  light: { key: 2.6, ambient: 2 },
};

/** Draws the board with Three.js, seen from directly above. */
export class Renderer implements BoardView {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera();
  private readonly renderer: THREE.WebGLRenderer;
  private readonly composer: EffectComposer;
  private readonly raycaster = new THREE.Raycaster();
  private readonly boardPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  private readonly balls = new BallLayer();
  private readonly grid = new THREE.LineSegments(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial(),
  );
  private readonly bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.14, 0.1, 0.2);
  private readonly keyLight = new THREE.DirectionalLight();
  private readonly ambientLight = new THREE.AmbientLight();
  private readonly hoverRing = createRing(0.35);
  private readonly selectedRing = createRing(0.9);
  private layout = new BoardLayout(1);
  /** The move being animated, if any. */
  private running: MoveResult | null = null;

  constructor(private readonly container: HTMLElement) {
    this.camera.position.set(0, 10, 0);
    this.camera.lookAt(0, 0, 0);

    this.renderer = new THREE.WebGLRenderer({ powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(getPixelRatio());
    container.appendChild(this.renderer.domElement);

    // Post-processing bypasses the canvas's own antialiasing, so multisample here.
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(this.bloom);
    // Converts to sRGB; without it colours come out far too dark. Tone mapping is left
    // off because it would crush the dark background and shift the player colours.
    this.composer.addPass(new OutputPass());

    this.keyLight.position.set(-4, 10, -5);
    this.scene.add(
      this.ambientLight,
      this.keyLight,
      this.grid,
      this.balls.group,
      this.hoverRing,
      this.selectedRing,
    );
    this.setTheme(THEMES[DEFAULT_THEME]);

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden || !this.running) return;
      this.balls.show(this.running.state.board);
      this.running = null;
    });
    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();

    let lastTime: number | null = null;
    this.renderer.setAnimationLoop((time) => {
      const dt = lastTime === null ? 0 : (time - lastTime) / 1000;
      lastTime = time;
      this.balls.update(Math.min(dt, MAX_FRAME_SECONDS));
      this.composer.render();
    });
  }

  showBoard(board: Board) {
    if (board.size !== this.layout.size) {
      this.layout = new BoardLayout(board.size);
      this.rebuildGrid();
    }
    this.running = null;
    this.balls.show(board);
  }

  async animateMove(result: MoveResult, onWave: (wave: Wave) => void): Promise<void> {
    // Browsers pause rendering in hidden tabs. Skip ahead there, because in an
    // online game other players may be waiting for this device to move on.
    if (document.hidden) {
      this.balls.show(result.state.board);
      return;
    }
    this.running = result;
    await this.balls.animateMove(result, onWave);
    if (this.running === result) this.running = null;
  }

  continueReaction(board: Board, winnerId: number) {
    if (!prefersReducedMotion()) void this.balls.continueReaction(board, winnerId);
  }

  setHoverCell(position: Position | null) {
    this.placeRing(this.hoverRing, position);
  }

  setSelectedCell(position: Position | null) {
    this.placeRing(this.selectedRing, position);
  }

  /** Recolours everything in place, so this does not disturb a move in progress. */
  setTheme(theme: Theme) {
    this.scene.background = new THREE.Color(theme.background);
    this.grid.material.color.set(theme.grid);
    this.hoverRing.material.color.set(theme.text);
    this.selectedRing.material.color.set(theme.text);
    this.balls.setTheme(theme);
    // On a light board, the board itself would glow and wash everything out.
    this.bloom.enabled = !theme.isLight;
    const { key, ambient } = theme.isLight ? LIGHT.light : LIGHT.dark;
    this.keyLight.intensity = key;
    this.ambientLight.intensity = ambient;
  }

  /** Saves power while the board is only a blurred background, where detail would not show. */
  setBackdrop(isBackdrop: boolean) {
    const ratio = isBackdrop ? BACKDROP_PIXEL_RATIO : getPixelRatio();
    this.renderer.setPixelRatio(ratio);
    this.composer.setPixelRatio(ratio);
    this.resize();
  }

  /** Finds the cell under a point given in viewport coordinates. */
  pickCell(clientX: number, clientY: number): Position | null {
    const rect = this.container.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      1 - ((clientY - rect.top) / rect.height) * 2,
    );
    this.raycaster.setFromCamera(pointer, this.camera);
    const point = this.raycaster.ray.intersectPlane(this.boardPlane, new THREE.Vector3());
    return point && this.layout.toCell(point);
  }

  private placeRing(ring: THREE.Mesh, position: Position | null) {
    ring.visible = position !== null;
    if (!position) return;
    const { x, z } = this.layout.toWorld(position);
    ring.position.set(x, 0.01, z);
    ring.scale.setScalar(this.layout.cellSize);
  }

  private rebuildGrid() {
    const half = BOARD_WORLD_SIZE / 2;
    const points: THREE.Vector3[] = [];
    for (let i = 0; i <= this.layout.size; i++) {
      const offset = -half + i * this.layout.cellSize;
      points.push(new THREE.Vector3(-half, 0, offset), new THREE.Vector3(half, 0, offset));
      points.push(new THREE.Vector3(offset, 0, -half), new THREE.Vector3(offset, 0, half));
    }
    this.grid.geometry.dispose();
    this.grid.geometry = new THREE.BufferGeometry().setFromPoints(points);
  }

  private resize() {
    const { clientWidth: width, clientHeight: height } = this.container;
    if (width === 0 || height === 0) return;

    // The container's CSS padding marks the area covered by the HUD. Fit the board
    // in what is left and centre it there.
    const style = getComputedStyle(this.container);
    const [top, right, bottom, left] = [
      style.paddingTop,
      style.paddingRight,
      style.paddingBottom,
      style.paddingLeft,
    ].map(parseFloat);
    const boardPixels = Math.max(1, Math.min(width - left - right, height - top - bottom));
    const unitsPerPixel = BOARD_WORLD_SIZE / boardPixels;
    const centerX = (left + width - right) / 2;
    const centerY = (top + height - bottom) / 2;
    this.camera.left = -centerX * unitsPerPixel;
    this.camera.right = (width - centerX) * unitsPerPixel;
    this.camera.top = centerY * unitsPerPixel;
    this.camera.bottom = (centerY - height) * unitsPerPixel;
    this.camera.updateProjectionMatrix();

    this.renderer.setSize(width, height);
    this.composer.setSize(width, height);
    // Resizing clears the canvas, which would show until the next frame.
    this.composer.render();
  }
}

/** A flat ring sized for a 1x1 cell. */
function createRing(opacity: number) {
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.42, 0.46, 48).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ transparent: true, opacity }),
  );
  ring.visible = false;
  return ring;
}
