import * as THREE from 'three';
import { createBoard, getCell, getCriticalMass } from '../game/board';
import { continueReaction } from '../game/reaction';
import type { Board, MoveResult, Position, Wave } from '../game/types';
import { DEFAULT_THEME, THEMES } from '../theme';
import type { Theme } from '../theme';
import { Animator } from './animator';
import { BoardLayout } from './boardLayout';
import { createHalo, createHaloMaterial, toHaloColor } from './halo';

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

interface CellBalls {
  owner: number | null;
  meshes: THREE.Mesh[];
  /** Current rotation of the cluster about its centre. */
  angle: number;
  /** World position of the cell centre. */
  center: THREE.Vector3;
  /** Away from the board, which is the way balls jump. */
  up: THREE.Vector3;
  /** Turns things that lie flat on top of the board to lie flat here. */
  rotation: THREE.Quaternion;
  criticalMass: number;
}

/** How a ball looks, and the halo around it on light boards. */
interface Look {
  ball: THREE.MeshStandardMaterial;
  halo: THREE.SpriteMaterial;
}

interface Flight {
  mesh: THREE.Mesh;
  target: CellBalls;
  from: THREE.Vector3;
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
  private theme: Theme = THEMES[DEFAULT_THEME];
  private readonly looks = this.theme.players.map(() => ({
    resting: createLook(0.04, 0.45),
    critical: createLook(0.5, 1),
    flying: createLook(1, 1),
  }));

  constructor() {
    this.setTheme(this.theme);
  }

  setTheme(theme: Theme) {
    this.theme = theme;
    // Adding light to a light board would not show.
    this.ringMaterial.blending = theme.isLight ? THREE.NormalBlending : THREE.AdditiveBlending;
    this.looks.forEach((looks, playerId) => {
      for (const { ball, halo } of Object.values(looks)) {
        ball.color.set(theme.players[playerId]);
        ball.emissive.set(theme.players[playerId]);
        halo.color.copy(toHaloColor(theme.players[playerId]));
        // Dark boards glow through bloom.
        halo.visible = theme.isLight;
      }
    });
  }

  /** Shows a board immediately, cancelling any move in progress. */
  show(board: Board) {
    this.generation++;
    this.animator.cancelAll();
    this.group.clear();
    this.layout = new BoardLayout(board);
    this.cells = this.layout.positions.map((position) => {
      const { owner, count } = getCell(board, position)!;
      const up = this.layout.getUp(position);
      const cell: CellBalls = {
        owner,
        meshes: [],
        angle: (position.x * 1.7 + position.y * 2.9) % (Math.PI * 2),
        center: this.layout.toWorld(position),
        up,
        rotation: new THREE.Quaternion().setFromUnitVectors(THREE.Object3D.DEFAULT_UP, up),
        criticalMass: getCriticalMass(board, position),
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
    const isCancelled = () => generation !== this.generation;

    await this.placeBall(move, move.playerId);
    let duration = WAVE_SECONDS;
    for (const wave of waves) {
      if (isCancelled()) return;
      onWave(wave);
      await this.animateWave(wave, move.playerId, duration);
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
      const fullness = Math.min(1, cell.meshes.length / (cell.criticalMass - 1));
      cell.angle += dt * (0.4 + fullness * fullness * 2.2);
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

  private async animateWave(wave: Wave, playerId: number, duration: number): Promise<void> {
    const generation = this.generation;
    const flights: Flight[] = [];
    const rings = wave.explosions.map(({ from }) => this.addRing(this.cellAt(from)));
    this.ringMaterial.color.set(this.theme.players[playerId]);

    for (const { from, to } of wave.explosions) {
      const source = this.cellAt(from);
      for (const position of to) {
        const target = this.cellAt(position);
        const mesh = source.meshes.pop()!;
        setLook(mesh, this.looks[playerId].flying);
        mesh.userData.scale = 1;
        const up = source.up.clone().add(target.up).normalize();
        flights.push({ mesh, target, from: mesh.position.clone(), up });
      }
      if (source.meshes.length === 0) source.owner = null;
    }

    await this.animator.run(duration, (t) => {
      const eased = easeInOutQuad(t);
      this.ringMaterial.opacity = 0.8 * (1 - t);
      for (const ring of rings) ring.scale.setScalar(this.layout.cellSize * (0.2 + 0.6 * eased));
      const height = Math.sin(t * Math.PI);
      const lift = height * this.layout.cellSize * HOP;
      const swell = this.isFlat ? 1 + height * SWELL : 1;
      for (const { mesh, target, from, up } of flights) {
        mesh.position.lerpVectors(from, target.center, eased).addScaledVector(up, lift);
        mesh.scale.setScalar(this.layout.ballRadius * swell);
      }
    });
    if (generation !== this.generation) return;

    this.group.remove(...rings);
    for (const { mesh, target } of flights) {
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
    const isCritical = count >= cell.criticalMass - 1;
    const pulse = isCritical ? 1 + Math.sin(this.time * 7 + cell.angle) * 0.06 : 1;
    const { critical, resting } = this.looks[cell.owner];

    cell.meshes.forEach((mesh, i) => {
      const place = this.layout
        .ballOffset(i, count, cell.angle)
        .applyQuaternion(cell.rotation)
        .add(cell.center);
      setLook(mesh, isCritical ? critical : resting);
      mesh.position.lerp(place, follow);
      mesh.scale.setScalar(this.layout.ballRadius * pulse * mesh.userData.scale);
    });
  }

  private addBall(cell: CellBalls): THREE.Mesh {
    const { ball, halo } = this.looks[cell.owner!].resting;
    const mesh = new THREE.Mesh(this.ballGeometry, ball);
    mesh.add(createHalo(halo));
    mesh.position.copy(cell.center);
    mesh.userData.scale = 1;
    cell.meshes.push(mesh);
    this.group.add(mesh);
    return mesh;
  }

  private cellAt({ x, y }: Position): CellBalls {
    return this.cellIndex.get(y * this.layout.size + x)!;
  }
}

function createLook(emissiveIntensity: number, haloOpacity: number): Look {
  return {
    ball: new THREE.MeshStandardMaterial({ emissiveIntensity, metalness: 0.1, roughness: 0.35 }),
    halo: createHaloMaterial(haloOpacity),
  };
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
