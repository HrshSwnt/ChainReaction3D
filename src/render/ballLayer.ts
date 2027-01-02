import * as THREE from 'three';
import { createBoard, getCell, getExtraBalls, getNeighbors } from '../game/board';
import { continueReaction } from '../engines/current';
import type { Board, MoveResult, PartyState, Position, PowerUpEffect, Wave } from '../game/types';
import { isWalledOff } from '../game/zones';
import { DEFAULT_THEME, THEMES, hasBloom } from '../theme';
import type { Theme } from '../theme';
import { Animator } from './animator';
import { BoardLayout } from './boardLayout';
import { createHalo, createHaloMaterial, setBurst, toHaloColor } from './halo';
import { SHIELD_RADIUS } from './partyLayer';
import { SpecialLayer } from './specialLayer';
import { allowToon } from './toon';

const PLACE_SECONDS = 0.18;
const WAVE_SECONDS = 0.32;
/** Long chains speed up, but each wave stays slow enough to follow. */
const MIN_WAVE_SECONDS = 0.14;
const WAVE_SPEEDUP = 0.94;
/** Slow, because it goes on behind the result and big flashes in quick succession are unpleasant. */
const BACKGROUND_WAVE_SECONDS = 0.55;
/** How high balls fly, in cells. Enough to clear the wall between two cubes. */
const HOP = 0.75;
/** How much flying balls swell when seen from straight above, where their height does not show. */
const SWELL = 0.35;
/** Balls from power-ups drop in one after another. */
const DROP_SECONDS = 0.35;
const DROP_GAP_SECONDS = 0.12;
/** How high they come from, in cells. */
const DROP_HEIGHT = 3;
const PULSE_SECONDS = 0.45;
/** A ball that hits a shield blows up into this many pieces. */
const SHARDS = 16;
const SHATTER_SECONDS = 0.6;
const VANISH_SECONDS = 0.45;
/** Frozen balls are this grey, with only a hint of whose they are. */
const FROST = { dark: '#8d99a6', light: '#a3adb8' };
const FROZEN_TINT = 0.28;
/** In comics, compared to the ball. */
const OUTLINE_SIZE = 1.13;

interface CellBalls {
  position: Position;
  owner: number | null;
  isFrozen: boolean;
  meshes: THREE.Mesh[];
  /** Current rotation of the cluster about its centre. */
  angle: number;
  /** World position of the cell centre. */
  center: THREE.Vector3;
  /** Away from the board, which is the way balls jump. */
  up: THREE.Vector3;
  /** Turns things that lie flat on top of the board to lie flat here. */
  rotation: THREE.Quaternion;
  neighborCount: number;
}

/** How a ball looks, and what is around it: a halo on light boards, or a star in comics. */
interface Look {
  ball: THREE.MeshStandardMaterial;
  halo: THREE.SpriteMaterial;
  /** How strong the halo is on light boards. */
  haloOpacity: number;
  /** Whether it is about to explode, or flying. */
  isHot: boolean;
}

interface Flight {
  mesh: THREE.Mesh;
  target: CellBalls;
  from: THREE.Vector3;
  to: THREE.Vector3;
  /** Whether it blows up on a shield, wall or block when it gets there. */
  isDoomed: boolean;
  /** Whether it was not in the cell before. */
  isNew: boolean;
  up: THREE.Vector3;
}

/**
 * Draws the balls. Meshes persist between moves and travel from cell to cell,
 * so what is on screen is always the same set of balls that the rules moved.
 */
export class BallLayer {
  readonly group = new THREE.Group();
  /** Whether the board is seen from straight above. */
  isFlat = false;
  private layout = new BoardLayout(createBoard(1));
  private cells: CellBalls[] = [];
  /** The same cells by y * size + x. */
  private cellIndex = new Map<number, CellBalls>();
  private readonly animator = new Animator();
  private time = 0;
  /** Changes whenever the board is replaced, so a running move can stop. */
  private generation = 0;

  private readonly ballGeometry = new THREE.SphereGeometry(1, 32, 24);
  private readonly ringGeometry = new THREE.RingGeometry(0.8, 1, 48).rotateX(-Math.PI / 2);
  /** Shared, because only one wave runs at a time. */
  private readonly ringMaterial = new THREE.MeshBasicMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  /** Ink around every ball in comics: the back of a slightly larger ball. */
  private readonly outlineMaterial = new THREE.MeshBasicMaterial({ side: THREE.BackSide });
  private theme: Theme = THEMES[DEFAULT_THEME];
  private readonly looks = this.theme.players.map(() => ({
    resting: createLook(0.04, 0.45, false),
    critical: createLook(0.5, 1, true),
    flying: createLook(1, 1, true),
    frozen: createLook(0, 0, false),
  }));

  /** The special cells count down as the balls reach them. */
  constructor(private readonly specials = new SpecialLayer()) {
    this.setTheme(this.theme);
  }

  setTheme(theme: Theme) {
    this.theme = theme;
    const isSleek = theme.style === 'sleek';
    // Adding light to a light board would not show.
    this.ringMaterial.blending = hasBloom(theme) ? THREE.AdditiveBlending : THREE.NormalBlending;
    this.outlineMaterial.visible = theme.style === 'cel';
    this.outlineMaterial.color.set(theme.border);
    this.looks.forEach((looks, playerId) => {
      for (const { ball, halo, haloOpacity, isHot } of Object.values(looks)) {
        ball.color.set(theme.players[playerId]);
        ball.emissive.set(theme.players[playerId]);
        halo.color.copy(toHaloColor(theme.players[playerId]));
        setBurst(halo, !isSleek);
        halo.opacity = isSleek ? haloOpacity : 1;
        // Dark boards glow through bloom.
        halo.visible = isSleek ? theme.isLight : isHot;
      }
      const { frozen } = looks;
      const color = new THREE.Color(theme.isLight ? FROST.light : FROST.dark);
      frozen.ball.color.copy(color.lerp(new THREE.Color(theme.players[playerId]), FROZEN_TINT));
      frozen.halo.visible = false;
    });
  }

  /** Shows a position immediately, cancelling any move in progress. */
  show(board: Board, party: PartyState | null = null) {
    this.generation++;
    this.animator.cancelAll();
    this.group.clear();
    this.layout = new BoardLayout(board);
    this.cells = this.layout.positions.map((position) => {
      const { owner, count } = getCell(board, position)!;
      const up = this.layout.getUp(position);
      const cell: CellBalls = {
        position,
        owner,
        isFrozen: isWalledOff(party, position),
        meshes: [],
        angle: (position.x * 1.7 + position.y * 2.9) % (Math.PI * 2),
        center: this.layout.toWorld(position),
        up,
        rotation: new THREE.Quaternion().setFromUnitVectors(THREE.Object3D.DEFAULT_UP, up),
        neighborCount: getNeighbors(board, position).length,
      };
      for (let i = 0; i < count; i++) this.addBall(cell);
      return cell;
    });
    this.cellIndex = new Map(
      this.layout.positions.map(({ x, y }, i) => [y * board.size + x, this.cells[i]]),
    );
    this.cells.forEach((cell) => this.arrange(cell, 1));
  }

  async animateMove({ move, waves }: MoveResult, onWave: (wave: Wave) => void): Promise<void> {
    const generation = this.generation;
    await this.placeBall(move, move.playerId);
    if (generation === this.generation) await this.animateWaves(waves, move.playerId, onWave);
  }

  async animatePowerUp(
    { action, playerId, landed, waves }: PowerUpEffect,
    onWave: (wave: Wave) => void,
  ): Promise<void> {
    const generation = this.generation;
    if (action.use === 'steal') {
      const cell = this.cellAt(action.at);
      cell.owner = playerId;
      await this.pulse([cell], playerId);
    } else if (action.use === 'grounded') {
      await this.pulse(this.cells.filter(({ owner }) => owner === action.playerId), playerId);
    } else if (action.use === 'shield') {
      await this.pulse([this.cellAt(action.at)], playerId);
    }
    await Promise.all(landed.map((position, i) => this.dropBall(position, playerId, i)));
    if (generation === this.generation) await this.animateWaves(waves, playerId, onWave);
  }

  /**
   * Shows what a zone did after a move: which balls are frozen, which vanished and which were
   * handed over. Everything else has to be on the board already.
   */
  async settle(board: Board, party: PartyState | null): Promise<void> {
    const taken: CellBalls[] = [];
    for (const cell of this.cells) {
      const { owner, count } = getCell(board, cell.position)!;
      cell.isFrozen = isWalledOff(party, cell.position);
      for (const mesh of cell.meshes.splice(count)) void this.vanish(mesh, cell.up);
      if (owner !== null && cell.owner !== owner) taken.push(cell);
      cell.owner = owner;
    }
    if (taken.length > 0) await this.pulse(taken, taken[0].owner!);
  }

  private async animateWaves(
    waves: readonly Wave[],
    playerId: number,
    onWave: (wave: Wave) => void,
  ): Promise<void> {
    const generation = this.generation;
    let duration = WAVE_SECONDS;
    for (const wave of waves) {
      if (generation !== this.generation) return;
      onWave(wave);
      await this.animateWave(wave, playerId, duration);
      duration = Math.max(MIN_WAVE_SECONDS, duration * WAVE_SPEEDUP);
    }
  }

  /** Carries on with the reaction that won the game, until it settles or a board is shown. */
  async continueReaction(board: Board, winnerId: number): Promise<void> {
    const generation = this.generation;
    for (const wave of continueReaction(board, winnerId)) {
      await this.animateWave(wave, winnerId, BACKGROUND_WAVE_SECONDS);
      if (generation !== this.generation) return;
    }
  }

  /** Advances animations by `dt` seconds. */
  update(dt: number) {
    this.time += dt;
    this.animator.tick(dt);
    const follow = 1 - Math.exp(-dt * 14);
    for (const cell of this.cells) {
      // Won boards can hold overfull cells, which should not spin any faster.
      const fullness = Math.min(1, cell.meshes.length / (this.getCriticalMass(cell) - 1));
      if (!cell.isFrozen) cell.angle += dt * (0.4 + fullness * fullness * 2.2);
      this.arrange(cell, follow);
    }
  }

  /** Owner and number of balls drawn in a cell. */
  getCell({ x, y }: Position): { owner: number | null; count: number } {
    const cell = this.cellAt({ x, y });
    return { owner: cell.owner, count: cell.meshes.length };
  }

  private placeBall(position: Position, playerId: number): Promise<void> {
    const cell = this.cellAt(position);
    cell.owner = playerId;
    const mesh = this.addBall(cell);
    return this.animator.run(PLACE_SECONDS, (t) => {
      mesh.userData.scale = Math.max(0.001, easeOutBack(t));
    });
  }

  /** Has a ball fall into a cell, after the `order` others that come first. */
  private async dropBall(position: Position, playerId: number, order: number): Promise<void> {
    const generation = this.generation;
    const cell = this.cellAt(position);
    const mesh = this.createBall(playerId);
    mesh.visible = false;
    const wait = order * DROP_GAP_SECONDS;
    await this.animator.run(wait + DROP_SECONDS, (t) => {
      const fall = (t * (wait + DROP_SECONDS) - wait) / DROP_SECONDS;
      mesh.visible = fall >= 0;
      const height = (1 - fall * fall) * DROP_HEIGHT * this.layout.cellSize;
      mesh.position.copy(cell.center).addScaledVector(cell.up, height);
      const swell = this.isFlat ? 1 + (1 - fall * fall) * SWELL * 2 : 1;
      mesh.scale.setScalar(this.layout.ballRadius * swell);
    });
    if (generation !== this.generation) return;
    cell.owner = playerId;
    cell.meshes.push(mesh);
  }

  /** Draws rings that close in on some cells. */
  private async pulse(cells: readonly CellBalls[], playerId: number): Promise<void> {
    const generation = this.generation;
    const rings = cells.map((cell) => this.addRing(cell));
    this.ringMaterial.color.set(this.theme.players[playerId]);
    await this.animator.run(PULSE_SECONDS, (t) => {
      this.ringMaterial.opacity = Math.sin(t * Math.PI);
      const size = this.layout.cellSize * (0.9 - 0.45 * easeInOutQuad(t));
      for (const ring of rings) ring.scale.setScalar(size);
    });
    if (generation === this.generation) this.group.remove(...rings);
  }

  /** Has a ball rise and shrink to nothing. Nothing waits for this. */
  private async vanish(mesh: THREE.Mesh, up: THREE.Vector3): Promise<void> {
    const start = mesh.position.clone();
    const size = mesh.scale.x;
    await this.animator.run(VANISH_SECONDS, (t) => {
      mesh.position.copy(start).addScaledVector(up, t * t * this.layout.cellSize * 0.6);
      mesh.scale.setScalar(Math.max(0.001, size * (1 - t)));
    });
    this.group.remove(mesh);
  }

  /** Blows a ball to pieces where it is. Nothing waits for this. */
  private async shatter(mesh: THREE.Mesh, up: THREE.Vector3): Promise<void> {
    const generation = this.generation;
    const center = mesh.position.clone();
    this.group.remove(mesh);
    const shards = Array.from({ length: SHARDS }, (_, i) => {
      const shard = new THREE.Mesh(this.ballGeometry, mesh.material);
      this.group.add(shard);
      // Evenly in all directions, but mostly away from the board.
      const y = 1 - (2 * (i + 0.5)) / SHARDS;
      const angle = i * 2.4;
      const ring = Math.sqrt(1 - y * y);
      const direction = new THREE.Vector3(Math.cos(angle) * ring, y, Math.sin(angle) * ring);
      return { shard, direction: direction.addScaledVector(up, 0.5) };
    });
    await this.animator.run(SHATTER_SECONDS, (t) => {
      const distance = this.layout.cellSize * 0.8 * (1 - (1 - t) ** 2);
      for (const { shard, direction } of shards) {
        shard.position.copy(center).addScaledVector(direction, distance);
        shard.scale.setScalar(Math.max(0.001, this.layout.ballRadius * 0.45 * (1 - t * t)));
      }
    });
    if (generation === this.generation) this.group.remove(...shards.map(({ shard }) => shard));
  }

  private async animateWave(wave: Wave, playerId: number, duration: number): Promise<void> {
    const generation = this.generation;
    const flights: Flight[] = [];
    const rings = wave.explosions.map(({ from }) => this.addRing(this.cellAt(from)));
    this.ringMaterial.color.set(this.theme.players[playerId]);
    // A block can break halfway through, and lets the rest in.
    const toDestroy = (wave.destroyed ?? []).map((position) => this.cellAt(position));

    for (const { from, to } of wave.explosions) {
      const source = this.cellAt(from);
      for (const position of to) {
        const target = this.cellAt(position);
        const ball = source.meshes.pop();
        // Unstable cells make up for the ball they are short of.
        const mesh = ball ?? this.createBall(playerId);
        if (!ball) mesh.position.copy(source.center);
        setLook(mesh, this.looks[playerId].flying);
        mesh.userData.scale = 1;
        const up = source.up.clone().add(target.up).normalize();
        const doomIndex = toDestroy.indexOf(target);
        const isDoomed = doomIndex >= 0;
        if (isDoomed) toDestroy.splice(doomIndex, 1);
        const end = target.center.clone();
        if (isDoomed) {
          const back = source.center.clone().sub(end).normalize();
          end.addScaledVector(back, this.layout.cellSize * SHIELD_RADIUS);
        }
        flights.push({ mesh, target, from: mesh.position.clone(), to: end, isDoomed, isNew: !ball, up });
      }
      if (source.meshes.length === 0) source.owner = null;
      this.specials.wearDown(from);
    }

    await this.animator.run(duration, (t) => {
      const eased = easeInOutQuad(t);
      this.ringMaterial.opacity = 0.8 * (1 - t);
      for (const ring of rings) ring.scale.setScalar(this.layout.cellSize * (0.2 + 0.6 * eased));
      const height = Math.sin(t * Math.PI);
      const lift = height * this.layout.cellSize * HOP;
      const swell = this.isFlat ? 1 + height * SWELL : 1;
      for (const { mesh, from, to, isNew, up } of flights) {
        mesh.position.lerpVectors(from, to, eased).addScaledVector(up, lift);
        const growth = isNew ? Math.min(1, 0.001 + t * 2.5) : 1;
        mesh.scale.setScalar(this.layout.ballRadius * swell * growth);
      }
    });
    if (generation !== this.generation) return;

    this.group.remove(...rings);
    for (const { mesh, target, isDoomed } of flights) {
      if (isDoomed) {
        void this.shatter(mesh, target.up);
        const isBlocked = this.specials.get(target.position)?.kind === 'block';
        // Walls stop balls before they get to what is inside.
        if (isBlocked && !target.isFrozen) this.specials.wearDown(target.position);
        continue;
      }
      target.owner = playerId;
      target.meshes.push(mesh);
    }
  }

  /** A ring that spreads out from an exploding cell. */
  private addRing({ center, rotation }: CellBalls): THREE.Mesh {
    const ring = new THREE.Mesh(this.ringGeometry, this.ringMaterial);
    ring.position.copy(center);
    ring.quaternion.copy(rotation);
    this.group.add(ring);
    return ring;
  }

  /** Moves resting balls toward their place in the cluster; `follow` of 1 snaps. */
  private arrange(cell: CellBalls, follow: number) {
    if (cell.owner === null) return;
    const count = cell.meshes.length;
    const isCritical = !cell.isFrozen && count >= this.getCriticalMass(cell) - 1;
    const pulse = isCritical ? 1 + Math.sin(this.time * 7 + cell.angle) * 0.06 : 1;
    const { critical, resting, frozen } = this.looks[cell.owner];
    const look = cell.isFrozen ? frozen : isCritical ? critical : resting;

    cell.meshes.forEach((mesh, i) => {
      const place = this.layout
        .ballOffset(i, count, cell.angle)
        .applyQuaternion(cell.rotation)
        .add(cell.center);
      setLook(mesh, look);
      mesh.position.lerp(place, follow);
      mesh.scale.setScalar(this.layout.ballRadius * pulse * mesh.userData.scale);
    });
  }

  private getCriticalMass({ neighborCount, position }: CellBalls): number {
    return neighborCount + getExtraBalls(this.specials.get(position));
  }

  private addBall(cell: CellBalls): THREE.Mesh {
    const mesh = this.createBall(cell.owner!);
    mesh.position.copy(cell.center);
    cell.meshes.push(mesh);
    return mesh;
  }

  private createBall(playerId: number): THREE.Mesh {
    const { ball, halo } = this.looks[playerId].resting;
    const mesh = new THREE.Mesh(this.ballGeometry, ball);
    const outline = new THREE.Mesh(this.ballGeometry, this.outlineMaterial);
    outline.scale.setScalar(OUTLINE_SIZE);
    mesh.add(createHalo(halo), outline);
    mesh.userData.scale = 1;
    this.group.add(mesh);
    return mesh;
  }

  private cellAt({ x, y }: Position): CellBalls {
    return this.cellIndex.get(y * this.layout.size + x)!;
  }
}

function createLook(emissiveIntensity: number, haloOpacity: number, isHot: boolean): Look {
  const ball = new THREE.MeshStandardMaterial({ emissiveIntensity, metalness: 0.1, roughness: 0.35 });
  allowToon(ball, true);
  return { ball, halo: createHaloMaterial(haloOpacity), haloOpacity, isHot };
}

function setLook(mesh: THREE.Mesh, { ball, halo }: Look) {
  mesh.material = ball;
  (mesh.children[0] as THREE.Sprite).material = halo;
}

function easeInOutQuad(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2;
}

function easeOutBack(t: number): number {
  const overshoot = 1.7;
  return 1 + (overshoot + 1) * (t - 1) ** 3 + overshoot * (t - 1) ** 2;
}
