import * as THREE from 'three';

const TEXTURE_SIZE = 64;
/** Of the texture's width. */
const STROKE_WIDTH = 0.13;

type Point = [x: number, y: number];

/** How to write each number, from 0 to 1 across and up. */
const STROKES: Record<number, Point[][]> = {
  1: [[[0.36, 0.64], [0.52, 0.78], [0.52, 0.22]]],
  2: [[...arc(0.5, 0.62, 0.16, 160, -45), [0.34, 0.24], [0.68, 0.24]]],
  3: [
    [...arc(0.49, 0.64, 0.14, 150, -90), [0.45, 0.5]],
    [[0.45, 0.5], ...arc(0.49, 0.36, 0.15, 90, -150)],
  ],
};

const textures = new Map<number, THREE.DataTexture>();

/** A white number on nothing. Drawn by hand, because a canvas only exists in browsers. */
export function getNumberTexture(number: number): THREE.DataTexture {
  const texture = textures.get(number) ?? createTexture((x, y) => {
    const lines = STROKES[number].flatMap((points) =>
      points.slice(1).map((end, i) => getDistance([x, y], points[i], end)),
    );
    return Math.min(...lines) - STROKE_WIDTH / 2;
  });
  textures.set(number, texture);
  return texture;
}

/** What numbers stand on, to be readable in front of anything. */
export const discTexture = createTexture((x, y) => Math.hypot(x - 0.5, y - 0.5) - 0.46);

/** Fills in everything that is at a distance below 0, with smooth edges. */
function createTexture(getEdgeDistance: (x: number, y: number) => number): THREE.DataTexture {
  const pixels = new Uint8Array(TEXTURE_SIZE * TEXTURE_SIZE * 4).fill(255);
  for (let i = 0; i < TEXTURE_SIZE * TEXTURE_SIZE; i++) {
    const x = ((i % TEXTURE_SIZE) + 0.5) / TEXTURE_SIZE;
    const y = (Math.floor(i / TEXTURE_SIZE) + 0.5) / TEXTURE_SIZE;
    const cover = 0.5 - getEdgeDistance(x, y) * TEXTURE_SIZE;
    pixels[i * 4 + 3] = Math.round(255 * Math.min(1, Math.max(0, cover)));
  }
  const texture = new THREE.DataTexture(pixels, TEXTURE_SIZE, TEXTURE_SIZE);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** From a point to the nearest point of a line. */
function getDistance([x, y]: Point, [ax, ay]: Point, [bx, by]: Point): number {
  const [dx, dy] = [bx - ax, by - ay];
  const along = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy);
  const t = Math.min(1, Math.max(0, along));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

/** Part of a circle, with angles in degrees. */
function arc(x: number, y: number, radius: number, from: number, to: number): Point[] {
  return Array.from({ length: 17 }, (_, i) => {
    const angle = ((from + ((to - from) * i) / 16) * Math.PI) / 180;
    return [x + Math.cos(angle) * radius, y + Math.sin(angle) * radius];
  });
}
