import * as THREE from 'three';

/** Shared by every material, so that switching themes changes all of them at once. */
const isToon = { value: false };
/** How many pixels the edge between two tones takes. Pixel art has none. */
const softness = { value: 0 };
/** Where the light comes from. Lower than the real one, so that balls seen from above have a shady side. */
const toonLight = { value: new THREE.Vector3(-0.55, 0.7, -0.5).normalize() };

/**
 * Lets a material be shaded in three flat tones instead, like a drawing. `isShiny` adds a white
 * spot, which only suits round things.
 */
export function allowToon(material: THREE.MeshStandardMaterial, isShiny: boolean) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { isToon, softness, toonLight, isShiny: { value: isShiny } });
    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        `uniform bool isToon;
        uniform bool isShiny;
        uniform float softness;
        uniform vec3 toonLight;
        float getTone(float value, float edge) {
          return clamp((value - edge) / max(fwidth(value) * softness, 0.0001) + 0.5, 0.0, 1.0);
        }
        void main() {`,
      )
      .replace(
        '#include <opaque_fragment>',
        `if (isToon) {
          vec3 light = normalize((viewMatrix * vec4(toonLight, 0.0)).xyz);
          float lit = dot(normal, light);
          float tone = mix(0.3, 0.58, getTone(lit, 0.0));
          tone = mix(tone, 1.0, getTone(lit, 0.5));
          // What glows is less dark on its shady side.
          float glow = max(emissive.r, max(emissive.g, emissive.b));
          outgoingLight = diffuseColor.rgb * mix(tone, 1.0, 0.45 * min(glow, 1.0));
          if (isShiny) {
            float shine = dot(normal, normalize(light + normalize(vViewPosition)));
            outgoingLight = mix(outgoingLight, vec3(1.0), 0.9 * getTone(shine, 0.965));
          }
        }
        #include <opaque_fragment>`,
      );
  };
}

export function setToon(on: boolean, isPixelated: boolean) {
  isToon.value = on;
  softness.value = isPixelated ? 0 : 1;
}
