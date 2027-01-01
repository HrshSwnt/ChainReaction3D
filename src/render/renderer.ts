import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { BoardView } from '../app/controller';
import { createBoard } from '../game/board';
import type { Board, MoveResult, Position, Wave } from '../game/types';
import { prefersReducedMotion } from '../reducedMotion';
import { DEFAULT_THEME, THEMES } from '../theme';
import type { Theme } from '../theme';
import { BallLayer } from './ballLayer';
import { BoardCamera } from './boardCamera';
import { BoardGrid, CellMarker } from './boardGrid';
import { BoardLayout } from './boardLayout';

/** Longest step fed to animations, so they resume smoothly after a hidden tab. */
const MAX_FRAME_SECONDS = 0.25;

const BACKDROP_PIXEL_RATIO = 0.5;
const getPixelRatio = () => Math.min(window.devicePixelRatio, 2);

/** Dark boards are lit softly because the balls glow. Without bloom they need more light. */
const LIGHT = {
  dark: { key: 1.7, ambient: 0.35 },
  light: { key: 2.6, ambient: 2 },
};

/** Draws the board with Three.js. */
export class Renderer implements BoardView {
  private readonly scene = new THREE.Scene();
  private readonly view = new BoardCamera();
  private readonly renderer: THREE.WebGLRenderer;
  private readonly composer: EffectComposer;

  private readonly balls = new BallLayer();
  private readonly grid = new BoardGrid();
  private readonly bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.14, 0.1, 0.2);
  private readonly keyLight = new THREE.DirectionalLight();
  private readonly ambientLight = new THREE.AmbientLight();
  private readonly hoverMarker = new CellMarker(0.4);
  private readonly selectedMarker = new CellMarker(1);
  private board = createBoard(1);
  private prefersFlat = false;
  private layout = new BoardLayout(this.board);
  /** The move being animated, if any. */
  private running: MoveResult | null = null;

  /** Whether the view was last reported as moved. */
  private isViewMoved = false;

  /** `onViewMoved` hears when someone changes the view, and when it goes back. */
  constructor(
    private readonly container: HTMLElement,
    private readonly onViewMoved: (isMoved: boolean) => void,
  ) {
    this.renderer = new THREE.WebGLRenderer({ powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(getPixelRatio());
    container.appendChild(this.renderer.domElement);

    // Post-processing bypasses the canvas's own antialiasing, so multisample here.
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.view.camera));
    this.composer.addPass(this.bloom);
    // Converts to sRGB; without it colours come out far too dark. Tone mapping is left
    // off because it would crush the dark background and shift the player colours.
    this.composer.addPass(new OutputPass());

    this.keyLight.position.set(-4, 10, -5);
    this.scene.add(
      this.ambientLight,
      this.keyLight,
      this.grid.group,
      this.balls.group,
      this.hoverMarker.group,
      this.selectedMarker.group,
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
      const step = Math.min(dt, MAX_FRAME_SECONDS);
      this.balls.update(step);
      this.view.update(step);
      this.composer.render();
    });
  }

  showBoard(board: Board) {
    this.board = board;
    this.layOut();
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
    this.hoverMarker.place(this.layout, position);
  }

  setSelectedCell(position: Position | null) {
    this.selectedMarker.place(this.layout, position);
  }

  /** Recolours everything in place, so this does not disturb a move in progress. */
  setTheme(theme: Theme) {
    this.scene.background = new THREE.Color(theme.background);
    this.grid.setTheme(theme);
    this.hoverMarker.setTheme(theme);
    this.selectedMarker.setTheme(theme);
    this.balls.setTheme(theme);
    // On a light board, the board itself would glow and wash everything out. The balls
    // have halos there instead.
    this.bloom.enabled = !theme.isLight;
    const { key, ambient } = theme.isLight ? LIGHT.light : LIGHT.dark;
    this.keyLight.intensity = key;
    this.ambientLight.intensity = ambient;
  }

  /** Switches between cubes and a plain grid, without disturbing a move in progress. */
  setFlat(isFlat: boolean) {
    this.prefersFlat = isFlat;
    this.setHoverCell(null);
    this.layOut();
  }

  /** Saves power while the board is only a blurred background, where detail would not show. */
  setBackdrop(isBackdrop: boolean) {
    this.view.reset({ animate: false });
    this.reportView();
    const ratio = isBackdrop ? BACKDROP_PIXEL_RATIO : getPixelRatio();
    this.renderer.setPixelRatio(ratio);
    this.composer.setPixelRatio(ratio);
    this.resize();
  }

  /** Finds the cell under a point given in viewport coordinates. */
  pickCell(clientX: number, clientY: number): Position | null {
    const rect = this.container.getBoundingClientRect();
    return this.view.pickCell(clientX - rect.left, clientY - rect.top);
  }

  /** Turns the board by a drag given in pixels. */
  rotateView(dx: number, dy: number) {
    this.view.rotate(dx, dy);
    this.reportView();
  }

  panView(dx: number, dy: number) {
    this.view.pan(dx, dy);
    this.reportView();
  }

  /** Zooms in on a point given in viewport coordinates. */
  zoomView(factor: number, clientX: number, clientY: number) {
    const rect = this.container.getBoundingClientRect();
    this.view.zoom(factor, clientX - rect.left, clientY - rect.top);
    this.reportView();
  }

  resetView() {
    this.view.reset({ animate: !prefersReducedMotion() });
    this.reportView();
  }

  private layOut() {
    this.layout = new BoardLayout(this.board, this.prefersFlat);
    this.balls.isFlat = this.layout.isFlat;
    this.grid.show(this.layout);
    this.fitBoard();
    this.reportView();
  }

  private reportView() {
    if (this.view.isMoved === this.isViewMoved) return;
    this.isViewMoved = this.view.isMoved;
    this.onViewMoved(this.isViewMoved);
  }

  private resize() {
    const { clientWidth: width, clientHeight: height } = this.container;
    if (width === 0 || height === 0) return;
    this.fitBoard();
    this.renderer.setSize(width, height);
    this.composer.setSize(width, height);
    // Resizing clears the canvas, which would show until the next frame.
    this.composer.render();
  }

  private fitBoard() {
    const { clientWidth: width, clientHeight: height } = this.container;
    // The container's CSS padding marks the area covered by the HUD.
    const style = getComputedStyle(this.container);
    this.view.fit(this.layout, {
      width,
      height,
      top: parseFloat(style.paddingTop),
      right: parseFloat(style.paddingRight),
      bottom: parseFloat(style.paddingBottom),
      left: parseFloat(style.paddingLeft),
    });
  }
}
