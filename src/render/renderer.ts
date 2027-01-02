import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { BoardView } from '../app/controller';
import { createBoard } from '../game/board';
import type {
  Board,
  GameState,
  MoveResult,
  PartyState,
  Position,
  PowerUpEffect,
  Wave,
} from '../game/types';
import { prefersReducedMotion } from '../reducedMotion';
import { DEFAULT_THEME, THEMES, hasBloom } from '../theme';
import type { Theme } from '../theme';
import { BallLayer } from './ballLayer';
import { BoardCamera } from './boardCamera';
import { BoardGrid, CellMarker, HintMarker } from './boardGrid';
import { BoardLayout } from './boardLayout';
import { PartyLayer } from './partyLayer';
import { SpecialLayer } from './specialLayer';
import { setToon } from './toon';
import { ZoneLayer } from './zoneLayer';

/** Longest step fed to animations, so they resume smoothly after a hidden tab. */
const MAX_FRAME_SECONDS = 0.25;

const BACKDROP_PIXEL_RATIO = 0.5;
const SAMPLES = 4;
/** Pixel art has this many pixels along each side of a cell, unless they would be too small to see. */
const PIXELS_PER_CELL = { game: 24, backdrop: 13 };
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

  private readonly specials = new SpecialLayer();
  private readonly balls = new BallLayer(this.specials);
  private readonly party = new PartyLayer();
  private readonly zone = new ZoneLayer();
  private readonly grid = new BoardGrid();
  private readonly bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.14, 0.1, 0.2);
  private readonly keyLight = new THREE.DirectionalLight();
  private readonly ambientLight = new THREE.AmbientLight();
  private readonly hoverMarker = new CellMarker(0.4);
  private readonly selectedMarker = new CellMarker(1);
  private readonly targetMarkers = new THREE.Group();
  private targets: CellMarker[] = [];
  private readonly hintMarkers = new THREE.Group();
  private hints: HintMarker[] = [];
  private theme: Theme = THEMES[DEFAULT_THEME];
  private board = createBoard(1);
  private prefersFlat = false;
  private layout = new BoardLayout(this.board);
  /** Where the animation that is running leads, if any. */
  private running: GameState | null = null;

  private isBackdrop = false;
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
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: SAMPLES });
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
      this.party.group,
      this.specials.group,
      this.zone.group,
      this.targetMarkers,
      this.hintMarkers,
      this.hoverMarker.group,
      this.selectedMarker.group,
    );
    this.setTheme(THEMES[DEFAULT_THEME]);

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden || !this.running) return;
      this.showCells(this.running.board, this.running.party);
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
      this.party.update(step);
      this.specials.update(step);
      this.zone.update(step);
      if (!prefersReducedMotion()) for (const marker of this.hints) marker.update(step);
      this.view.update(step);
      this.composer.render();
    });
  }

  showBoard(board: Board, party: PartyState | null = null) {
    this.board = board;
    this.layOut();
    this.running = null;
    this.specials.isStill = prefersReducedMotion();
    this.showCells(board, party);
    this.party.show(board, party);
    this.zone.isStill = prefersReducedMotion();
    this.zone.show(party);
  }

  animateMove(result: MoveResult, onWave: (wave: Wave) => void): Promise<void> {
    return this.animate(result.state, () => this.balls.animateMove(result, onWave));
  }

  animatePowerUp(
    effect: PowerUpEffect,
    after: GameState,
    onWave: (wave: Wave) => void,
  ): Promise<void> {
    return this.animate(after, () => this.balls.animatePowerUp(effect, onWave));
  }

  updateParty(after: GameState): Promise<void> {
    const { board, party } = after;
    this.party.change(party!);
    this.zone.change(party!);
    this.specials.change(board);
    return this.animate(after, () => this.balls.settle(board, party));
  }

  /** Shows the balls and special cells immediately. */
  private showCells(board: Board, party: PartyState | null) {
    this.specials.show(board);
    this.balls.show(board, party);
  }

  private async animate(after: GameState, run: () => Promise<void>): Promise<void> {
    // Browsers pause rendering in hidden tabs. Skip ahead there, because in an
    // online game other players may be waiting for this device to move on.
    if (document.hidden) {
      this.showCells(after.board, after.party);
      return;
    }
    this.running = after;
    await run();
    if (this.running === after) this.running = null;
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

  setTargets(positions: readonly Position[]) {
    this.targets = this.mark(this.targetMarkers, this.targets, positions, () => new CellMarker(0.6));
  }

  setHint(positions: readonly Position[]) {
    this.hints = this.mark(this.hintMarkers, this.hints, positions, () => new HintMarker());
  }

  /** Replaces all the markers in a group. */
  private mark<T extends CellMarker>(
    group: THREE.Group,
    old: readonly T[],
    positions: readonly Position[],
    create: () => T,
  ): T[] {
    group.clear();
    for (const marker of old) marker.dispose();
    return positions.map((position) => {
      const marker = create();
      marker.setTheme(this.theme);
      marker.place(this.layout, position);
      group.add(marker.group);
      return marker;
    });
  }

  /** Recolours everything in place, so this does not disturb a move in progress. */
  setTheme(theme: Theme) {
    this.theme = theme;
    this.scene.background = new THREE.Color(theme.background);
    this.grid.setTheme(theme);
    this.hoverMarker.setTheme(theme);
    this.selectedMarker.setTheme(theme);
    this.balls.setTheme(theme);
    this.party.setTheme(theme);
    this.specials.setTheme(theme);
    this.zone.setTheme(theme);
    for (const marker of [...this.targets, ...this.hints]) marker.setTheme(theme);
    // On a light board, the board itself would glow and wash everything out. The balls
    // have halos there instead.
    this.bloom.enabled = hasBloom(theme);
    const isPixelated = theme.style === 'pixel';
    setToon(theme.style !== 'sleek', isPixelated);
    this.renderer.domElement.style.imageRendering = isPixelated ? 'pixelated' : '';
    // The edges of pixel art are not smooth.
    for (const target of [this.composer.renderTarget1, this.composer.renderTarget2]) {
      target.samples = isPixelated ? 0 : SAMPLES;
      target.dispose();
    }
    this.resize();
    const { key, ambient } = theme.isLight ? LIGHT.light : LIGHT.dark;
    this.keyLight.intensity = key;
    this.ambientLight.intensity = ambient;
  }

  /** Switches between cubes and a plain grid, without disturbing a move in progress. */
  setFlat(isFlat: boolean) {
    this.prefersFlat = isFlat;
    this.setHoverCell(null);
    this.layOut();
    for (const marker of [this.selectedMarker, ...this.targets, ...this.hints]) {
      marker.relocate(this.layout);
    }
  }

  /** Saves power while the board is only a blurred background, where detail would not show. */
  setBackdrop(isBackdrop: boolean) {
    this.view.reset({ animate: false });
    this.reportView();
    this.isBackdrop = isBackdrop;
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
    this.zone.setLayout(this.layout);
    this.specials.setLayout(this.layout);
    this.fitBoard();
    // Pixel art depends on how large the cells are.
    if (this.getRatio() !== this.renderer.getPixelRatio()) this.resize();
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
    const ratio = this.getRatio();
    this.renderer.setPixelRatio(ratio);
    this.composer.setPixelRatio(ratio);
    this.renderer.setSize(width, height);
    this.composer.setSize(width, height);
    // Resizing clears the canvas, which would show until the next frame.
    this.composer.render();
  }

  /** How many pixels to draw for each of the page's. */
  private getRatio(): number {
    if (this.theme.style !== 'pixel') return this.isBackdrop ? BACKDROP_PIXEL_RATIO : getPixelRatio();
    const { game, backdrop } = PIXELS_PER_CELL;
    const size = this.view.cellPixels / (this.isBackdrop ? backdrop : game);
    // Whole pixels of the screen, so that all of them are equally large.
    return window.devicePixelRatio / Math.max(2, Math.round(size * window.devicePixelRatio));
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
