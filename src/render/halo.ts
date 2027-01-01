import * as THREE from 'three';

/** Width of a halo compared to its ball. */
const HALO_SIZE = 3.2;
/** How far behind its ball a halo counts as being, compared to its width. */
const DEPTH = 2.5 / (2 * HALO_SIZE);
const TEXTURE_SIZE = 64;
const MIN_LIGHTNESS = 0.55;

/** A soft round spot that fades out towards its rim. Shared by every halo. */
const haloTexture = createHaloTexture();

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
  const pixels = new Uint8Array(TEXTURE_SIZE * TEXTURE_SIZE * 4).fill(255);
  for (let i = 0; i < TEXTURE_SIZE * TEXTURE_SIZE; i++) {
    const x = ((i % TEXTURE_SIZE) + 0.5) / TEXTURE_SIZE - 0.5;
    const y = (Math.floor(i / TEXTURE_SIZE) + 0.5) / TEXTURE_SIZE - 0.5;
    const fade = Math.max(0, 1 - 2 * Math.hypot(x, y));
    pixels[i * 4 + 3] = Math.round(255 * fade ** 1.5);
  }
  const texture = new THREE.DataTexture(pixels, TEXTURE_SIZE, TEXTURE_SIZE);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
