import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createBoard } from '../game/board';
import type { Board, Crate, PartyState, Position, Shield } from '../game/types';
import { DEFAULT_THEME, THEMES } from '../theme';
import type { Theme } from '../theme';
import { Animator } from './animator';
import { BoardLayout } from './boardLayout';

/** In cells. Balls blow up when they get this close to a shielded cell. */
export const SHIELD_RADIUS = 0.47;
/** In cells. Large enough to see the balls inside. */
const CRATE_SIZE = 0.7;
const BEAM_WIDTH = 0.13;
/** In cells. Crates fall from here. */
const DROP_HEIGHT = 4;
const DROP_SECONDS = 0.6;
const CHANGE_SECONDS = 0.35;
/** Wood, which is unlike the colour of any player. */
const WOOD = { dark: '#d0a77d', light: '#8b5e34' };
const LOCKED_OPACITY = { frame: 0.55, sides: 0.05 };
const OPEN_OPACITY = { frame: 1, sides: 0.3 };

/** A crate or a shield. Its parts can fade, so they do not share materials. */
interface Item {
  group: THREE.Group;
  position: THREE.Vector3;
  up: THREE.Vector3;
  parts: { material: THREE.MeshBasicMaterial | THREE.LineBasicMaterial; opacity: number }[];
  setTheme(theme: Theme): void;
}

interface CrateItem extends Item {
  isLocked: boolean;
}

/** Draws what lies on the board in Party games: crates and shields. */
export class PartyLayer {
  readonly group = new THREE.Group();
  private layout = new BoardLayout(createBoard(1));
  private readonly crates = new Map<string, CrateItem>();
  private readonly shields = new Map<string, Item>();
  private readonly animator = new Animator();
  private theme: Theme = THEMES[DEFAULT_THEME];
  private time = 0;

  private readonly frameGeometry = createFrame();
  private readonly sidesGeometry = new THREE.BoxGeometry(0.9, 0.9, 0.9);
  private readonly bubbleGeometry = new THREE.SphereGeometry(1, 32, 16);
  private readonly netGeometry = new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(1, 1));

  setTheme(theme: Theme) {
    this.theme = theme;
    for (const item of this.items()) item.setTheme(theme);
  }

  /** Shows a position immediately. Null is a game without any of this. */
  show(board: Board, party: PartyState | null) {
    this.animator.cancelAll();
    this.group.clear();
    this.crates.clear();
    this.shields.clear();
    this.layout = new BoardLayout(board);
    for (const crate of party?.crates ?? []) this.addCrate(crate);
    for (const shield of party?.shields ?? []) this.addShield(shield);
  }

  /** Shows what changed since the last position. */
  change({ crates, shields }: PartyState) {
    const landed = crates.filter((crate) => !this.crates.has(toKey(crate)));
    const raised = shields.filter((shield) => !this.shields.has(toKey(shield)));
    this.removeMissing(this.crates, crates);
    this.removeMissing(this.shields, shields);

    for (const crate of crates) {
      const item = this.crates.get(toKey(crate));
      if (item && item.isLocked !== crate.isLocked) this.setLocked(item, crate.isLocked);
    }
    for (const crate of landed) {
      const item = this.addCrate(crate);
      void this.animator.run(DROP_SECONDS, (t) => {
        const height = (1 - bounce(t)) * DROP_HEIGHT * this.layout.cellSize;
        item.group.position.copy(item.position).addScaledVector(item.up, height);
      });
    }
    for (const shield of raised) {
      const item = this.addShield(shield);
      void this.animator.run(CHANGE_SECONDS, (t) => {
        item.group.scale.setScalar(this.layout.cellSize * SHIELD_RADIUS * (1.6 - 0.6 * t));
        fade(item, t);
      });
    }
  }

  /** Advances animations by `dt` seconds. */
  update(dt: number) {
    this.time += dt;
    this.animator.tick(dt);
    for (const { isLocked, group } of this.crates.values()) {
      if (!isLocked) group.children[0].rotation.y = this.time * 0.9;
    }
    for (const { group } of this.shields.values()) {
      group.children[0].rotation.y = this.time * 0.4;
    }
  }

  /** How many crates and shields are drawn, without those on their way out. */
  get counts() {
    return { crates: this.crates.size, shields: this.shields.size };
  }

  private items(): Item[] {
    return [...this.crates.values(), ...this.shields.values()];
  }

  private addCrate(crate: Crate): CrateItem {
    const frame = new THREE.MeshBasicMaterial({ transparent: true });
    const sides = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false });
    const body = new THREE.Group();
    body.add(
      new THREE.Mesh(this.frameGeometry, frame),
      new THREE.Mesh(this.sidesGeometry, sides),
    );
    const item: CrateItem = {
      ...this.place(crate, body, CRATE_SIZE),
      parts: [
        { material: frame, opacity: 1 },
        { material: sides, opacity: 1 },
      ],
      isLocked: crate.isLocked,
      setTheme: ({ isLight, mutedText }) => {
        const color = item.isLocked ? mutedText : WOOD[isLight ? 'light' : 'dark'];
        for (const { material } of item.parts) material.color.set(color);
      },
    };
    this.crates.set(toKey(crate), item);
    this.setLocked(item, crate.isLocked);
    return item;
  }

  private setLocked(item: CrateItem, isLocked: boolean) {
    item.isLocked = isLocked;
    const { frame, sides } = isLocked ? LOCKED_OPACITY : OPEN_OPACITY;
    item.parts[0].opacity = frame;
    item.parts[1].opacity = sides;
    fade(item, 1);
    item.setTheme(this.theme);
  }

  private addShield(shield: Shield): Item {
    const bubble = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false });
    const net = new THREE.LineBasicMaterial({ transparent: true });
    const body = new THREE.Group();
    body.add(
      new THREE.LineSegments(this.netGeometry, net),
      new THREE.Mesh(this.bubbleGeometry, bubble),
    );
    const item: Item = {
      ...this.place(shield, body, SHIELD_RADIUS),
      parts: [
        { material: bubble, opacity: 0.16 },
        { material: net, opacity: 0.8 },
      ],
      setTheme: ({ players, text }) => {
        bubble.color.set(players[shield.playerId]);
        net.color.set(players[shield.playerId]).lerp(new THREE.Color(text), 0.35);
      },
    };
    item.setTheme(this.theme);
    fade(item, 1);
    this.shields.set(toKey(shield), item);
    return item;
  }

  /** Puts something in the middle of a cell, standing on its floor. `size` is in cells. */
  private place(cell: Position, body: THREE.Group, size: number) {
    const group = new THREE.Group();
    group.add(body);
    const position = this.layout.toWorld(cell);
    const up = this.layout.getUp(cell);
    group.position.copy(position);
    group.quaternion.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, up);
    group.scale.setScalar(this.layout.cellSize * size);
    this.group.add(group);
    return { group, position, up };
  }

  /** Lets go of everything that is no longer on the board. */
  private removeMissing(items: Map<string, Item>, left: readonly Position[]) {
    const keys = new Set(left.map(toKey));
    for (const [key, item] of items) {
      if (keys.has(key)) continue;
      items.delete(key);
      const { x: size } = item.group.scale;
      void this.animator
        .run(CHANGE_SECONDS, (t) => {
          item.group.scale.setScalar(size * (1 + 0.7 * t));
          fade(item, 1 - t);
        })
        .then(() => this.group.remove(item.group));
    }
  }
}

function toKey({ x, y }: Position): string {
  return `${x},${y}`;
}

/** Shows every part at a share of how strong it normally is. */
function fade({ parts }: Item, share: number) {
  for (const { material, opacity } of parts) material.opacity = opacity * share;
}

/** Falls from 0 to 1, then hops twice. */
function bounce(t: number): number {
  const [n, d] = [7.5625, 2.75];
  if (t < 1 / d) return n * t * t;
  if (t < 2 / d) return n * (t - 1.5 / d) ** 2 + 0.75;
  if (t < 2.5 / d) return n * (t - 2.25 / d) ** 2 + 0.9375;
  return n * (t - 2.625 / d) ** 2 + 0.984375;
}

/** The twelve beams of a crate one unit wide. */
function createFrame(): THREE.BufferGeometry {
  const edge = 0.5 - BEAM_WIDTH / 2;
  const beams = [-edge, edge].flatMap((a) =>
    [-edge, edge].flatMap((b) => [
      new THREE.BoxGeometry(1, BEAM_WIDTH, BEAM_WIDTH).translate(0, a, b),
      new THREE.BoxGeometry(BEAM_WIDTH, 1, BEAM_WIDTH).translate(a, 0, b),
      new THREE.BoxGeometry(BEAM_WIDTH, BEAM_WIDTH, 1).translate(a, b, 0),
    ]),
  );
  return mergeGeometries(beams);
}
