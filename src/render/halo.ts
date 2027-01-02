import * as THREE from 'three';

/** Width of a halo compared to its ball. */
const HALO_SIZE = 3.2;
/** How far behind its ball a halo counts as being, compared to its width. */
const DEPTH = 2.5 / (2 * HALO_SIZE);
/** Compared to the ball's radius. */
const BURST_INNER = 1.25;
const BURST_OUTER = 1.75;
const BURST_POINTS = 11;
const MIN_LIGHTNESS = 0.55;

/** A soft round spot that fades out towards its rim. Shared by every halo. */
const haloTexture = createHaloTexture();
const burstTexture = createBurstTexture();

/**
 * The glow of a ball on a light board. Bloom adds light, which cannot show on a background
 * that is almost white, so this spreads the ball's colour over it instead.
 */
export function createHalo(material: THREE.SpriteMaterial): THREE.Sprite {
  const halo = new THREE.Sprite(material);
  // Balls have a radius of 1 before scaling, and the halo is scaled along with its ball.
  halo.scale.setScalar(2 * HALO_SIZE);
  return halo;
}

/** Shows a star with sharp edges instead, like a comic does for something about to go off. */
export function setBurst(material: THREE.SpriteMaterial, isBurst: boolean) {
  material.map = isBurst ? burstTexture : haloTexture;
}

export function createHaloMaterial(opacity: number): THREE.SpriteMaterial {
  const material = new THREE.SpriteMaterial({ map: haloTexture, opacity, depthWrite: false });
  // Draws it where it is, but compares its depth as if it were further away. Otherwise it
  // would cover parts of the other balls in its cell.
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <logdepthbuf_vertex>',
      `#include <logdepthbuf_vertex>
      vec4 behind = projectionMatrix * (mvPosition - vec4(0.0, 0.0, scale.x * ${DEPTH.toFixed(3)}, 0.0));
      gl_Position.z = behind.z / behind.w * gl_Position.w;`,
    );
  };
  return material;
}

/** Brightens a ball's colour. Colours that stand out on a light board look like shadows on it. */
export function toHaloColor(color: string): THREE.Color {
  const { h, l } = new THREE.Color(color).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
  return new THREE.Color().setHSL(h, 1, Math.max(l, MIN_LIGHTNESS), THREE.SRGBColorSpace);
}

function createHaloTexture(): THREE.DataTexture {
  return createSpot(64, (x, y) => Math.max(0, 1 - 2 * Math.hypot(x, y)) ** 1.5);
}

function createBurstTexture(): THREE.DataTexture {
  const size = 256;
  return createSpot(size, (x, y) => {
    const turn = (Math.atan2(y, x) / (2 * Math.PI) + 1) * BURST_POINTS;
    const point = Math.abs((turn % 1) * 2 - 1);
    const edge = (BURST_INNER + (BURST_OUTER - BURST_INNER) * point) / (2 * HALO_SIZE);
    return Math.min(1, Math.max(0, (edge - Math.hypot(x, y)) * size + 0.5));
  });
}

/** Fills a texture with white. `getOpacity` takes places from -0.5 to 0.5. */
function createSpot(size: number, getOpacity: (x: number, y: number) => number) {
  const pixels = new Uint8Array(size * size * 4).fill(255);
  for (let i = 0; i < size * size; i++) {
    const x = ((i % size) + 0.5) / size - 0.5;
    const y = (Math.floor(i / size) + 0.5) / size - 0.5;
    pixels[i * 4 + 3] = Math.round(255 * getOpacity(x, y));
  }
  const texture = new THREE.DataTexture(pixels, size, size);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
