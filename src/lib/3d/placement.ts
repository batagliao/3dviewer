import type { Box3, Mesh } from "three";

/** Place the unrotated plate on Z=0 without modifying shared geometry. */
export function placeOnBed(mesh: Mesh, localBounds: Box3) {
  mesh.position.z = -localBounds.min.z;
}
