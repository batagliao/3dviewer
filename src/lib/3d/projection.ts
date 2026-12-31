import { OrthographicCamera, PerspectiveCamera, type Vector3 } from "three";

export type ViewerCamera = PerspectiveCamera | OrthographicCamera;
export const FOV = 45;

// Match the visible height at the orbit target in both projections.
export function switchProjection(camera: ViewerCamera, target: Vector3): ViewerCamera {
  const { near, far, position } = camera;
  let next: ViewerCamera;
  if (camera instanceof PerspectiveCamera) {
    const halfHeight = position.distanceTo(target) * Math.tan(camera.getEffectiveFOV() * Math.PI / 360);
    next = new OrthographicCamera(-camera.aspect, camera.aspect, 1, -1, near, far);
    next.zoom = 1 / halfHeight;
    next.position.copy(position);
  } else {
    next = new PerspectiveCamera(FOV, camera.right / camera.top, near, far);
    const distance = camera.top / camera.zoom / Math.tan(FOV * Math.PI / 360);
    next.position.copy(position).sub(target).setLength(Math.min(far / 2, Math.max(near * 2, distance))).add(target);
  }
  next.up.copy(camera.up);
  next.lookAt(target);
  next.updateProjectionMatrix();
  return next;
}
