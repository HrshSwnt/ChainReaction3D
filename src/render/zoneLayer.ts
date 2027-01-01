import * as THREE from 'three';
import { createBoard } from '../game/board';
import type { PartyState, Zone, ZoneKind } from '../game/types';
import { isClosedIn, isInArea } from '../game/zones';
import { DEFAULT_THEME, THEMES } from '../theme';
import type { Theme } from '../theme';
import { BoardLayout } from './boardLayout';

/** In cells. */
const BORDER_WIDTH = 0.09;
/** Stripes and the gaps between them are this wide, measured along the side of a cell. */
const STRIPE_WIDTH = 0.25;
/** Keeps the markings just above the floor of the board. */
const LIFT = 0.01;
const BORDER_OPACITY = 0.95;

interface Style {
  /** The danger colour of the theme if left out. */
  color?: { dark: string; light: string };
  /** Whether the inside is striped rather than filled. */
  isStriped: boolean;
  inside: { dark: number; light: number };
  /** See-through walls up to the top of the cubes. */
  fence: number;
  /** Whether it is covered as well, like a solid block. */
  hasLid: boolean;
}

const STYLES: Record<ZoneKind, Style> = {
  closed: { isStriped: true, inside: { dark: 0.3, light: 0.4 }, fence: 0.16, hasLid: false },
  clear: {
    color: { dark: '#ffab40', light: '#b35900' },
    ...{ isStriped: false, inside: { dark: 0.06, light: 0.16 }, fence: 0.13, hasLid: true },
  },
  freeze: {
    color: { dark: '#bfe6ff', light: '#3f7fa8' },
    ...{ isStriped: false, inside: { dark: 0.12, light: 0.2 }, fence: 0.2, hasLid: false },
  },
};
/** While a zone is only announced, its border swings between this share and all of it. */
const FAINTEST = 0.35;
const PULSE_SECONDS = 1.6;
const FADE_SECONDS = 0.4;

/** Of a cell. */
const CORNERS = [
  [-0.5, -0.5],
  [-0.5, 0.5],
  [0.5, 0.5],
  [0.5, -0.5],
];
const AXES = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];

/** Marks a zone with a pulsing border. Once it is closed, its inside and a fence show its kind. */
export class ZoneLayer {
  readonly group = new THREE.Group();
  /** Stops the pulsing, for people who want less movement. */
  isStill = false;
  private readonly border = createPart();
  private readonly inside = createPart();
  private readonly fence = createPart();
  private layout = new BoardLayout(createBoard(1));
  private zone: Zone | null = null;
  /** Also of a zone that is still fading away. */
  private kind: ZoneKind = 'closed';
  private isClosed = false;
  /** From 0 to 1: how far the zone has appeared, and how far it has closed. */
  private presence = 0;
  private closure = 0;
  private time = 0;
  private theme: Theme = THEMES[DEFAULT_THEME];

  constructor() {
    this.group.add(this.border, this.inside, this.fence);
  }

  setTheme(theme: Theme) {
    this.theme = theme;
    this.paint();
  }

  setLayout(layout: BoardLayout) {
    this.layout = layout;
    this.draw();
  }

  /** Shows a position immediately. Null is a game without zones. */
  show(party: PartyState | null) {
    this.zone = null;
    this.presence = 0;
    this.closure = 0;
    if (party) this.change(party);
    if (this.zone) this.presence = 1;
    if (this.isClosed) this.closure = 1;
    this.update(0);
  }

  /** Fades to a new position. */
  change({ zone, round }: PartyState) {
    this.isClosed = isClosedIn(zone, round);
    if (zone === this.zone) return;
    const isSameArea = zone && this.zone && zone.closesAt === this.zone.closesAt;
    this.zone = zone;
    // The old one stays drawn while it fades away.
    if (zone && !isSameArea) {
      this.kind = zone.kind;
      this.time = 0;
      this.paint();
      this.draw();
    }
  }

  /** Advances animations by `dt` seconds. */
  update(dt: number) {
    this.time += dt;
    const step = dt / FADE_SECONDS;
    this.presence = approach(this.presence, this.zone ? 1 : 0, step);
    this.closure = approach(this.closure, this.isClosed ? 1 : 0, step);
    this.group.visible = this.presence > 0;

    const swing = this.isStill
      ? 1
      : 0.5 - 0.5 * Math.cos((this.time / PULSE_SECONDS) * Math.PI * 2);
    const pulse = FAINTEST + (1 - FAINTEST) * Math.max(swing, this.closure);
    const closed = this.closure * this.presence;
    const { inside, fence } = STYLES[this.kind];
    this.border.material.opacity = BORDER_OPACITY * pulse * this.presence;
    this.inside.material.opacity = inside[this.theme.isLight ? 'light' : 'dark'] * closed;
    this.fence.material.opacity = fence * closed;
  }

  /** What can be seen, for tests. */
  get status(): 'none' | 'announced' | 'closed' {
    if (!this.zone) return 'none';
    return this.isClosed ? 'closed' : 'announced';
  }

  private paint() {
    const { color } = STYLES[this.kind];
    const { isLight, danger } = this.theme;
    for (const { material } of [this.border, this.inside, this.fence]) {
      material.color.set(color?.[isLight ? 'light' : 'dark'] ?? danger);
    }
  }

  private draw() {
    const { layout, zone } = this;
    const border: THREE.Vector3[] = [];
    const inside: THREE.Vector3[] = [];
    const { isStriped, hasLid } = STYLES[this.kind];
    const fence: THREE.Vector3[] = [];
    const cells = zone ? layout.positions.filter((position) => isInArea(zone, position)) : [];
    const taken = new Set(cells.map((position) => toKey(layout.toWorld(position))));
    const size = layout.cellSize;
    // The floors of a bent board cross each other, so there the markings go on its surface.
    const isBent = layout.sides.length > 1;
    const level = isBent ? 1 + LIFT : LIFT;

    for (const position of cells) {
      const center = layout.toWorld(position);
      const openSides = layout.getOpenSides(position);
      for (const up of openSides) {
        const [across, along] = AXES.filter((axis) => axis.dot(up) === 0);
        /** A point of a cell, from -0.5 to 0.5 across it and at a height from its floor. */
        const at = (right: THREE.Vector3, u: number, v: number, height = level) =>
          center
            .clone()
            .addScaledVector(right, u * size)
            .addScaledVector(right === across ? along : across, v * size)
            .addScaledVector(up, (height - 0.5) * size);

        const fill = (height: number) =>
          toTriangles(CORNERS.map(([u, v]) => at(across, u, v, height)));
        for (let k = 0; isStriped && k * STRIPE_WIDTH < 2; k += 2) {
          const [a, b] = getDiagonal(k * STRIPE_WIDTH);
          const [d, c] = getDiagonal((k + 1) * STRIPE_WIDTH);
          inside.push(...toTriangles([a, b, c, d].map(([u, v]) => at(across, u, v))));
        }
        if (!isStriped) inside.push(...fill(level));
        if (hasLid && !layout.isFlat && !isBent) fence.push(...fill(1));

        for (const axis of [across, along]) {
          for (const sign of [-1, 1]) {
            const out = axis.clone().multiplyScalar(sign);
            // Around an edge of the board, the zone carries on along the other side.
            const isEdge = openSides.some((side) => side.equals(out));
            if (isEdge || taken.has(toKey(center.clone().addScaledVector(out, size)))) continue;
            const outer = sign * 0.5;
            const inner = sign * (0.5 - BORDER_WIDTH);
            border.push(
              ...toTriangles([
                at(axis, outer, -0.5),
                at(axis, outer, 0.5),
                at(axis, inner, 0.5),
                at(axis, inner, -0.5),
              ]),
            );
            if (layout.isFlat || isBent) continue;
            fence.push(
              ...toTriangles([
                at(axis, outer, -0.5, 0),
                at(axis, outer, 0.5, 0),
                at(axis, outer, 0.5, 1),
                at(axis, outer, -0.5, 1),
              ]),
            );
          }
        }
      }
    }
    replacePoints(this.border, border);
    replacePoints(this.inside, inside);
    replacePoints(this.fence, fence);
  }
}

function createPart() {
  return new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
}

/** Where a diagonal crosses a cell. They go from one corner at 0 to the opposite one at 2. */
function getDiagonal(distance: number): [u: number, v: number][] {
  const [low, high] = distance <= 1 ? [0, distance] : [distance - 1, 1];
  return [
    [high - 0.5, low - 0.5],
    [low - 0.5, high - 0.5],
  ];
}

function toTriangles([a, b, c, d]: THREE.Vector3[]) {
  return [a, b, c, a, c, d];
}

function toKey(point: THREE.Vector3): string {
  return point.toArray().map((value) => Math.round(value * 1000)).join();
}

function replacePoints(mesh: THREE.Mesh, points: THREE.Vector3[]) {
  mesh.geometry.dispose();
  mesh.geometry = new THREE.BufferGeometry().setFromPoints(points);
}

function approach(value: number, goal: number, step: number): number {
  return value < goal ? Math.min(goal, value + step) : Math.max(goal, value - step);
}
