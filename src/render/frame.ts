import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** The twelve beams along the edges of a cube one unit wide. */
export function createFrame(beamWidth: number): THREE.BufferGeometry {
  const edge = 0.5 - beamWidth / 2;
  const beams = [-edge, edge].flatMap((a) =>
    [-edge, edge].flatMap((b) => [
      new THREE.BoxGeometry(1, beamWidth, beamWidth).translate(0, a, b),
      new THREE.BoxGeometry(beamWidth, 1, beamWidth).translate(a, 0, b),
      new THREE.BoxGeometry(beamWidth, beamWidth, 1).translate(a, b, 0),
    ]),
  );
  return mergeGeometries(beams);
}
