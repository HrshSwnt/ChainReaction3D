import * as THREE from 'three';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import type { Position } from '../game/types';
import { DEFAULT_THEME, THEMES, getHintColor } from '../theme';
import type { Theme } from '../theme';
import type { BoardLayout } from './boardLayout';

/** The far edges are fainter, so that it is clear which side of a cube is open. */
const DEPTH_OPACITY = 0.5;
/** Tinted walls and floors make the lines read as cubes. */
const FLOOR_OPACITY = 0.1;
const WALL_OPACITY = 0.16;
/**
 * A bent board is seen through more walls, so they are fainter and the lines around the
 * open sides stand out more. This is how far those go from the grid colour to the text colour.
 */
const BENT = { wallOpacity: 0.07, depthOpacity: 0.25, rimContrast: 0.3 };
/** The same for a plain grid, which has nothing but its lines. */
const FLAT_CONTRAST = 0.2;
/** Comics have thick lines, in cells, and more colour between them. */
const CEL = { lineWidth: 0.045, floorOpacity: 0.16, wallOpacity: 0.3, markerSize: 0.91 };
/** How strongly a marked floor shows. Dark tints on a light board are much harder to see. */
const MARKED_FLOOR = { dark: 0.12, light: 0.35 };
const HINTED_FLOOR = 0.45;
/** How long a hint takes to fade and come back, and how far it fades. */
const PULSE_SECONDS = 1.4;
const PULSE_LOW = 0.5;

const DIRECTIONS = [-1, 1].flatMap((sign) => [
  new THREE.Vector3(sign, 0, 0),
  new THREE.Vector3(0, sign, 0),
  new THREE.Vector3(0, 0, sign),
]);

interface Face {
  corners: THREE.Vector3[];
  /** Open sides are not drawn, so that the balls can be seen. */
  isOpen: boolean;
  isFloor: boolean;
}

interface Edge {
  points: THREE.Vector3[];
  /** Whether it is next to an open side, and so stands out. */
  isBright: boolean;
}

/** Draws the board as one layer of see-through cubes, or as a plain grid. */
export class BoardGrid {
  readonly group = new THREE.Group();
  private readonly rim = new THREE.LineSegments(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial(),
  );
  private readonly depths = new THREE.LineSegments(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ transparent: true, opacity: DEPTH_OPACITY }),
  );
  private readonly floor = new THREE.Mesh(
    new THREE.BufferGeometry(),
    createTint(FLOOR_OPACITY),
  );
  private readonly walls = new THREE.Mesh(new THREE.BufferGeometry(), createTint(WALL_OPACITY));

  /** Takes the place of the rim in comics. Other lines are always as thin as they can be. */
  private readonly thickRim = new LineSegments2(
    new LineSegmentsGeometry(),
    new LineMaterial({ worldUnits: true }),
  );

  private theme: Theme = THEMES[DEFAULT_THEME];
  private isBent = false;
  private isFlat = false;

  constructor() {
    this.group.add(this.floor, this.walls, this.depths, this.rim, this.thickRim);
  }

  setTheme(theme: Theme) {
    this.theme = theme;
    this.updateMaterials();
  }

  show(layout: BoardLayout) {
    this.isBent = layout.sides.length > 1;
    this.isFlat = layout.isFlat;
    this.updateMaterials();

    // Cubes share sides and edges. Drawing them twice would make them look brighter.
    const faces = new Map<string, Face>();
    const edges = new Map<string, Edge>();
    for (const position of layout.positions) {
      const center = layout.toWorld(position);
      const openSides = layout.getOpenSides(position);
      for (const direction of DIRECTIONS) {
        const isOpen = openSides.some((side) => side.equals(direction));
        const isFloor = openSides.some((side) => side.dot(direction) === -1);
        const corners = getFaceCorners(center, direction, layout.cellSize);
        const key = toKey(corners);
        // The floor of a cube on an edge is the wall of the next one.
        faces.set(key, { corners, isOpen, isFloor: isFloor && !faces.has(key) });
        corners.forEach((corner, i) => {
          const points = [corner, corners[(i + 1) % corners.length]];
          const edge = edges.get(toKey(points));
          // A plain grid is drawn on the floor, below the balls.
          const isBright = this.isFlat ? isFloor : isOpen;
          edges.set(toKey(points), { points, isBright: isBright || !!edge?.isBright });
        });
      }
    }

    const tinted = [...faces.values()].filter(({ isOpen }) => !isOpen);
    const floors = tinted.filter(({ isFloor }) => isFloor);
    const walls = tinted.filter(({ isFloor }) => !isFloor);
    const rim = [...edges.values()].filter(({ isBright }) => isBright);
    const depths = [...edges.values()].filter(({ isBright }) => !isBright);
    const toTriangles = ({ corners: [a, b, c, d] }: Face) => [a, b, c, a, c, d];
    const rimPoints = rim.flatMap(({ points }) => points);
    replacePoints(this.rim, rimPoints);
    this.thickRim.geometry.dispose();
    this.thickRim.geometry = new LineSegmentsGeometry();
    this.thickRim.geometry.setPositions(rimPoints.flatMap((point) => point.toArray()));
    this.thickRim.material.linewidth = CEL.lineWidth * layout.cellSize;
    replacePoints(this.depths, depths.flatMap(({ points }) => points));
    replacePoints(this.floor, floors.flatMap(toTriangles));
    replacePoints(this.walls, walls.flatMap(toTriangles));
  }

  private updateMaterials() {
    const { rim, depths, floor, walls, theme, isBent, isFlat } = this;
    for (const part of [depths, floor, walls]) part.visible = !isFlat;
    for (const { material } of [rim, depths, floor, walls]) material.color.set(theme.grid);
    const contrast = isBent ? BENT.rimContrast : isFlat ? FLAT_CONTRAST : 0;
    rim.material.color.lerp(new THREE.Color(theme.text), contrast);
    const isCel = theme.style === 'cel';
    rim.visible = !isCel;
    this.thickRim.visible = isCel;
    this.thickRim.material.color.copy(rim.material.color);
    depths.material.opacity = isBent ? BENT.depthOpacity : DEPTH_OPACITY;
    floor.material.opacity = isCel ? CEL.floorOpacity : FLOOR_OPACITY;
    walls.material.opacity = isBent ? BENT.wallOpacity : isCel ? CEL.wallOpacity : WALL_OPACITY;
  }
}

/** Marks one cube, by its edges and its floor. */
export class CellMarker {
  readonly group = new THREE.Group();
  protected readonly edges: THREE.LineSegments<THREE.EdgesGeometry, THREE.LineBasicMaterial>;
  protected readonly floor: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  /** Takes the place of the edges in comics, just inside the thick lines of the board. */
  protected readonly thickEdges: LineSegments2;

  private position: Position | null = null;

  constructor(private readonly opacity: number) {
    this.edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry()),
      new THREE.LineBasicMaterial({ transparent: true, opacity }),
    );
    this.floor = new THREE.Mesh(
      new THREE.PlaneGeometry().rotateX(-Math.PI / 2).translate(0, -0.5, 0),
      new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }),
    );
    this.thickEdges = new LineSegments2(
      new LineSegmentsGeometry().fromEdgesGeometry(this.edges.geometry),
      new LineMaterial({ worldUnits: true, transparent: true, opacity }),
    );
    this.thickEdges.scale.setScalar(CEL.markerSize);
    this.group.add(this.edges, this.floor, this.thickEdges);
    this.group.visible = false;
  }

  setTheme({ text, isLight, style }: Theme) {
    this.setStyle(style, text);
    this.floor.material.opacity = this.opacity * MARKED_FLOOR[isLight ? 'light' : 'dark'];
  }

  protected setStyle(style: Theme['style'], color: string) {
    for (const { material } of [this.edges, this.floor, this.thickEdges]) material.color.set(color);
    this.edges.visible = style !== 'cel';
    this.thickEdges.visible = style === 'cel';
  }

  /** Call when the board is laid out in another way. */
  relocate(layout: BoardLayout) {
    this.place(layout, this.position);
  }

  place(layout: BoardLayout, position: Position | null) {
    this.position = position;
    this.group.visible = position !== null;
    if (!position) return;
    this.group.position.copy(layout.toWorld(position));
    this.group.scale.setScalar(layout.cellSize);
    this.thickEdges.material.linewidth = CEL.lineWidth * layout.cellSize;
    const [side] = layout.getOpenSides(position);
    this.group.quaternion.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, side);
  }

  dispose() {
    for (const { geometry, material } of [this.edges, this.floor, this.thickEdges]) {
      geometry.dispose();
      material.dispose();
    }
  }
}

/** Points out one cube by pulsing in a colour of its own. */
export class HintMarker extends CellMarker {
  private time = 0;

  constructor() {
    super(1);
  }

  override setTheme(theme: Theme) {
    this.setStyle(theme.style, getHintColor(theme));
    this.setStrength(1);
  }

  update(seconds: number) {
    this.time += seconds;
    const wave = (1 + Math.cos((this.time / PULSE_SECONDS) * 2 * Math.PI)) / 2;
    this.setStrength(PULSE_LOW + (1 - PULSE_LOW) * wave);
  }

  private setStrength(strength: number) {
    this.edges.material.opacity = strength;
    this.thickEdges.material.opacity = strength;
    this.floor.material.opacity = strength * HINTED_FLOOR;
  }
}

function createTint(opacity: number) {
  return new THREE.MeshBasicMaterial({
    transparent: true,
    opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/** The corners of one side of a cube, in order around it. */
function getFaceCorners(center: THREE.Vector3, direction: THREE.Vector3, cubeSize: number) {
  const across = new THREE.Vector3(direction.y, direction.z, direction.x);
  const along = new THREE.Vector3().crossVectors(direction, across);
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([u, v]) =>
    direction
      .clone()
      .addScaledVector(across, u)
      .addScaledVector(along, v)
      .multiplyScalar(cubeSize / 2)
      .add(center),
  );
}

/** The same for the same points in any order. */
function toKey(points: THREE.Vector3[]): string {
  return points
    .map((point) => point.toArray().map((value) => Math.round(value * 1000)).join())
    .sort()
    .join(' ');
}

function replacePoints(object: THREE.LineSegments | THREE.Mesh, points: THREE.Vector3[]) {
  object.geometry.dispose();
  object.geometry = new THREE.BufferGeometry().setFromPoints(points);
}
