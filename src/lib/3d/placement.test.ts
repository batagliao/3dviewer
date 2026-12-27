import { Box3, BoxGeometry, Mesh, PerspectiveCamera, Vector3 } from "three";
import { expect, it } from "vitest";
import { fitCameraToObject } from "./metrics";
import { placeOnBed } from "./placement";

it.each([-12, 0, 12])("grounds a plate centered at Z=%i and frames its world center", z => {
  const geometry = new BoxGeometry(4, 6, 10).translate(0, 0, z);
  geometry.computeBoundingBox();
  const mesh = new Mesh(geometry);
  const bounds = geometry.boundingBox!;
  placeOnBed(mesh, bounds);
  placeOnBed(mesh, bounds);
  expect(new Box3().setFromObject(mesh).min.toArray()).toEqual([-2, -3, 0]);
  expect(bounds.min.z).toBe(z - 5);
  expect(geometry.getAttribute("position").getZ(0)).toBe(z + 5);

  const camera = new PerspectiveCamera();
  camera.up.set(0, 0, 1);
  camera.position.set(1, -1, 1);
  const controls = { target: new Vector3(), update() {} };
  fitCameraToObject(camera, controls, mesh);
  expect(controls.target.toArray()).toEqual([0, 0, 5]);
});
