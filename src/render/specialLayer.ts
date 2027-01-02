import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { allPositions, createBoard, getCell } from '../game/board';
import type { Board, Position, Special, SpecialKind } from '../game/types';
import { DEFAULT_THEME, THEMES } from '../theme';
import type { Theme } from '../theme';
import { Animator } from './animator';
import { BoardLayout } from './boardLayout';
import { createFrame } from './frame';
import { discTexture, getNumberTexture, getPixelNumberTexture, plateTexture } from './numbers';
import { allowToon } from './toon';

/** In cells. Balls blow up just before they touch a block. */
const SIZES: Record<SpecialKind, number> = { unstable: 0.96, sturdy: 0.96, block: 0.84 };
const COLORS: Record<SpecialKind, { dark: string; light: string }> = {
  unstable: { dark: '#ff5330', light: '#d83a12' },
  sturdy: { dark: '#7d8ca3', light: '#66788f' },
  block: { dark: '#717b8f', light: '#8f98a8' },
};
const CRACK_COLORS = { dark: '#12141b', light: '#3d4450' };
/** In cells. */
const NUMBER_SIZE = 0.36;
/** Pixel art needs more room for them. */
const PIXEL_NUMBER_SIZE = 0.42;
/** From the middle of a cell, in cells. Most go to a corner, where they do not cover the balls. */
const NUMBER_PLACE = new THREE.Vector3(0.29, 0.5, -0.29);
const BLOCK_NUMBER_PLACE = new THREE.Vector3(0, 0.5, 0);
/** How far the numbers float above a bent board. */
const BENT_NUMBER_HEIGHT = 0.7;

const APPEAR_SECONDS = 0.4;
const LEAVE_SECONDS = 0.35;
const HIT_SECONDS = 0.3;
const BREAK_SECONDS = 0.7;
/** A block breaks into this many pieces along each side. */
const PIECES = 3;

interface Item {
  position: Position;
  kind: SpecialKind;
  left: number;
  group: THREE.Group;
  body: THREE.Group;
  number: THREE.Group;
  digit: THREE.SpriteMaterial;
  parts: { material: THREE.Material & { color: THREE.Color }; opacity: number }[];
  /** On blocks, one for every time they were hit. */
  cracks: THREE.Object3D[];
  /** From 0 to 1, while it appears or goes away. */
  presence: number;
}

/** Draws the special cells of Party games, and the numbers that count down above them. */
export class SpecialLayer {
  readonly group = new THREE.Group();
  /** Stops the flickering, for people who want less movement. */
  isStill = false;
  private layout = new BoardLayout(createBoard(1));
  private readonly items = new Map<string, Item>();
  /** No longer on the board, but still fading away. */
  private readonly leaving = new Set<Item>();
  private readonly animator = new Animator();
  private theme: Theme = THEMES[DEFAULT_THEME];
  private time = 0;

  private readonly boxGeometry = new THREE.BoxGeometry();
  private readonly frameGeometry = createFrame(0.1);
  private readonly cornerGeometry = createCorners();
  private readonly crackGeometries = [createCracks(1), createCracks(2)];

  setTheme(theme: Theme) {
    this.theme = theme;
    for (const item of [...this.items.values(), ...this.leaving]) this.paint(item);
  }

  setLayout(layout: BoardLayout) {
    this.layout = layout;
    for (const item of this.items.values()) this.placeNumber(item);
  }

  /** Shows a position immediately. */
  show(board: Board) {
    this.animator.cancelAll();
    this.group.clear();
    this.items.clear();
    this.leaving.clear();
    for (const position of allPositions(board)) {
      const { special } = getCell(board, position)!;
      if (special) this.add(position, special).presence = 1;
    }
    this.update(0);
  }

  /** Shows what changed since the last position. */
  change(board: Board) {
    for (const position of allPositions(board)) {
      const { special } = getCell(board, position)!;
      const item = this.items.get(toKey(position));
      if (item && item.kind === special?.kind) {
        if (item.left !== special.left) this.setLeft(item, special.left);
        continue;
      }
      if (item) void this.fadeOut(item);
      if (special) void this.appear(this.add(position, special));
    }
  }

  /** What is drawn in a cell. */
  get(position: Position): Special | undefined {
    const item = this.items.get(toKey(position));
    return item && { kind: item.kind, left: item.left };
  }

  /** Counts a special cell down by one, as the rules do when it explodes or a ball hits it. */
  wearDown(position: Position) {
    const item = this.items.get(toKey(position));
    if (!item) return;
    if (item.left > 1) this.setLeft(item, item.left - 1);
    else if (item.kind === 'block') void this.shatter(item);
    else void this.fadeOut(item);
  }

  /** Advances animations by `dt` seconds. */
  update(dt: number) {
    this.time += dt;
    this.animator.tick(dt);
    for (const item of [...this.items.values(), ...this.leaving]) {
      const { kind, parts, position, presence } = item;
      const phase = position.x * 2.1 + position.y * 3.7;
      const share = kind === 'unstable' && !this.isStill ? flicker(this.time + phase) : 1;
      for (const { material, opacity } of parts) material.opacity = opacity * presence * share;
      for (const sprite of item.number.children) {
        (sprite as THREE.Sprite).material.opacity = presence;
      }
    }
  }

  private add(position: Position, { kind, left }: Special): Item {
    const item: Item = {
      ...{ position, kind, left, presence: 0, parts: [], cracks: [] },
      group: new THREE.Group(),
      body: new THREE.Group(),
      number: new THREE.Group(),
      digit: new THREE.SpriteMaterial({ depthTest: false }),
    };
    this.build(item);
    const disc = new THREE.Sprite(new THREE.SpriteMaterial({ map: discTexture, depthTest: false }));
    const digit = new THREE.Sprite(item.digit);
    // In front of everything, so that the balls never hide it.
    disc.renderOrder = 1;
    digit.renderOrder = 2;
    item.number.add(disc, digit);

    const { cellSize } = this.layout;
    item.group.position.copy(this.layout.toWorld(position));
    item.group.scale.setScalar(cellSize);
    item.body.scale.setScalar(SIZES[kind]);
    item.group.add(item.body, item.number);
    this.placeNumber(item);
    this.group.add(item.group);
    this.items.set(toKey(position), item);
    this.paint(item);
    return item;
  }

  private build({ kind, body, parts, cracks }: Item) {
    if (kind === 'unstable') {
      const corners = new THREE.MeshBasicMaterial({ transparent: true });
      const sides = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false });
      body.add(
        new THREE.Mesh(this.cornerGeometry, corners),
        new THREE.Mesh(this.boxGeometry, sides),
      );
      parts.push({ material: corners, opacity: 1 }, { material: sides, opacity: 0.11 });
      return;
    }
    const material = new THREE.MeshStandardMaterial({
      ...{ transparent: true, metalness: 0.2, roughness: 0.5 },
    });
    allowToon(material, false);
    const isBlock = kind === 'block';
    body.add(new THREE.Mesh(isBlock ? this.boxGeometry : this.frameGeometry, material));
    parts.push({ material, opacity: 1 });
    if (!isBlock) return;
    const crackMaterial = new THREE.MeshBasicMaterial({
      ...{ transparent: true, side: THREE.DoubleSide },
    });
    parts.push({ material: crackMaterial, opacity: 1 });
    for (const geometry of this.crackGeometries) {
      cracks.push(new THREE.Mesh(geometry, crackMaterial));
    }
    body.add(...cracks);
  }

  private paint(item: Item) {
    const { kind, parts, cracks, number, digit } = item;
    const shade = this.theme.isLight ? 'light' : 'dark';
    for (const { material } of parts) material.color.set(COLORS[kind][shade]);
    if (cracks.length > 0) parts[1].material.color.set(CRACK_COLORS[shade]);
    const disc = (number.children[0] as THREE.Sprite).material;
    disc.color.set(this.theme.surface);
    disc.map = this.isPixelated ? plateTexture : discTexture;
    digit.color.set(this.theme.text);
    number.scale.setScalar(this.numberSize);
    this.showLeft(item);
  }

  private placeNumber({ position, kind, number }: Item) {
    if (this.layout.sides.length > 1) {
      number.position.copy(this.layout.getUp(position)).multiplyScalar(BENT_NUMBER_HEIGHT);
    } else {
      number.position.copy(kind === 'block' ? BLOCK_NUMBER_PLACE : NUMBER_PLACE);
    }
    number.scale.setScalar(this.numberSize);
  }

  private get isPixelated(): boolean {
    return this.theme.style === 'pixel';
  }

  private get numberSize(): number {
    return this.isPixelated ? PIXEL_NUMBER_SIZE : NUMBER_SIZE;
  }

  private showLeft({ left, digit, cracks }: Item) {
    digit.map = this.isPixelated ? getPixelNumberTexture(left) : getNumberTexture(left);
    cracks.forEach((crack, i) => (crack.visible = left <= cracks.length - i));
  }

  private setLeft(item: Item, left: number) {
    item.left = left;
    this.showLeft(item);
    void this.animator.run(HIT_SECONDS, (t) => {
      const jolt = Math.sin(t * Math.PI);
      item.number.scale.setScalar(this.numberSize * (1 + 0.6 * jolt));
      const size = item.kind === 'block' ? 1 - 0.08 * jolt : 1;
      item.body.scale.setScalar(SIZES[item.kind] * size);
    });
  }

  private appear(item: Item): Promise<void> {
    return this.animator.run(APPEAR_SECONDS, (t) => {
      item.presence = t;
      item.body.scale.setScalar(SIZES[item.kind] * (1.35 - 0.35 * (1 - (1 - t) ** 3)));
    });
  }

  private async fadeOut(item: Item): Promise<void> {
    this.letGo(item);
    await this.animator.run(LEAVE_SECONDS, (t) => {
      item.presence = Math.min(item.presence, 1 - t);
      item.group.scale.setScalar(this.layout.cellSize * (1 + 0.15 * t));
    });
    this.remove(item);
  }

  /** Has a block fly to pieces. */
  private async shatter(item: Item): Promise<void> {
    this.letGo(item);
    const [stone] = item.body.children as THREE.Mesh[];
    item.body.clear();
    item.number.clear();
    const steps = Array.from({ length: PIECES }, (_, i) => (i + 0.5) / PIECES - 0.5);
    const pieces = steps.flatMap((x) =>
      steps.flatMap((y) =>
        steps.map((z) => {
          const piece = new THREE.Mesh(this.boxGeometry, stone.material);
          item.body.add(piece);
          return { piece, from: new THREE.Vector3(x, y, z) };
        }),
      ),
    );
    const up = this.layout.getUp(item.position);
    await this.animator.run(BREAK_SECONDS, (t) => {
      const spread = 1 + 1.5 * (1 - (1 - t) ** 2);
      for (const { piece, from } of pieces) {
        // They jump up, and then fall back down.
        piece.position.copy(from).multiplyScalar(spread).addScaledVector(up, 1.6 * t - 2.2 * t * t);
        piece.rotation.set(from.y * t * 9, from.z * t * 9, from.x * t * 9);
        piece.scale.setScalar(Math.max(0.001, (1 - t * t) / PIECES));
      }
    });
    this.remove(item);
  }

  private letGo(item: Item) {
    this.items.delete(toKey(item.position));
    this.leaving.add(item);
  }

  private remove(item: Item) {
    this.leaving.delete(item);
    this.group.remove(item.group);
  }
}

function toKey({ x, y }: Position): string {
  return `${x},${y}`;
}

/** An uneven, but gentle flicker from about half to full strength. */
function flicker(time: number): number {
  return 0.76 + 0.14 * Math.sin(time * 5.3) + 0.1 * Math.sin(time * 8.9 + 1);
}

/** Three short beams in each corner of a cube one unit wide. */
function createCorners(): THREE.BufferGeometry {
  const [length, width] = [0.27, 0.055];
  const beams = [-1, 1].flatMap((x) =>
    [-1, 1].flatMap((y) =>
      [-1, 1].flatMap((z) =>
        [0, 1, 2].map((axis) => {
          const size = [0, 1, 2].map((i) => (i === axis ? length : width));
          const [cx, cy, cz] = [x, y, z].map((sign, i) => (sign * (1 - size[i])) / 2);
          return new THREE.BoxGeometry(...size).translate(cx, cy, cz);
        }),
      ),
    ),
  );
  return mergeGeometries(beams);
}

/** Jagged lines on every side of a cube one unit wide. They are the same for each `seed`. */
function createCracks(seed: number): THREE.BufferGeometry {
  const WIDTH = 0.045;
  const points: THREE.Vector3[] = [];
  const noise = (i: number) => (Math.sin(i * 127.1 + seed * 311.7) * 43758.5) % 1;
  for (let side = 0; side < 6; side++) {
    const turn = new THREE.Euler(
      side < 4 ? (side * Math.PI) / 2 : 0,
      0,
      side < 4 ? 0 : side === 4 ? Math.PI / 2 : -Math.PI / 2,
    );
    // From one edge, through somewhere near the middle, to another.
    const line = [-0.5, -0.22, 0.05, 0.28, 0.5].map((along, i) => {
      const off = i === 0 || i === 4 ? 0.3 * noise(side * 7 + i) : 0.17 * noise(side * 7 + i);
      return seed === 1 ? [along, off] : [off, along];
    });
    // The second cracks also branch off.
    const lines = [line];
    if (seed === 2) lines.push([line[2], [0.5 * Math.sign(noise(side)), 0.4 * noise(side + 50)]]);
    for (const path of lines) {
      for (let i = 1; i < path.length; i++) {
        const [[ax, az], [bx, bz]] = [path[i - 1], path[i]];
        const length = Math.hypot(bx - ax, bz - az) || 1;
        const [nx, nz] = [((bz - az) / length) * (WIDTH / 2), ((ax - bx) / length) * (WIDTH / 2)];
        const corners = [
          [ax + nx, az + nz],
          [bx + nx, bz + nz],
          [bx - nx, bz - nz],
          [ax - nx, az - nz],
        ].map(([u, v]) => new THREE.Vector3(u, 0.503, v).applyEuler(turn));
        const [a, b, c, d] = corners;
        points.push(a, b, c, a, c, d);
      }
    }
  }
  return new THREE.BufferGeometry().setFromPoints(points);
}
