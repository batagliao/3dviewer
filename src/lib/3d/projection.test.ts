import { expect, it } from "vitest";
import { BoxGeometry, Mesh, OrthographicCamera, PerspectiveCamera, Vector3 } from "three";
import { switchProjection } from "./projection";
import { fitCameraToObject } from "./metrics";

it("preserves scale at a panned target and converts orthographic zoom to distance", () => {
  const target = new Vector3(3, 2, 1);
  const camera = new PerspectiveCamera(45, 2);
  camera.position.copy(target).add(new Vector3(0, 0, 10));
  camera.lookAt(target);
  camera.updateMatrixWorld();
  const point = target.clone().add(new Vector3(1, 1, 0));
  const ortho = switchProjection(camera, target);
  ortho.updateMatrixWorld();
  expect(point.clone().project(ortho).x).toBeCloseTo(point.clone().project(camera).x);
  ortho.zoom *= 2;
  const back = switchProjection(ortho, target);
  expect(back.position.distanceTo(target)).toBeCloseTo(5);
  expect(back).toMatchObject({ aspect: 2 });
});

it("fits a model in a narrow orthographic viewport after zooming", () => {
  const camera = new OrthographicCamera(-0.5, 0.5, 1, -1);
  camera.position.z = 10;
  camera.zoom = 100;
  fitCameraToObject(camera, { target: new Vector3(), update() {} }, new Mesh(new BoxGeometry(10, 2, 2)));
  expect(camera.right / camera.zoom).toBeGreaterThan(5);
});
