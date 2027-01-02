import { BoxGeometry, Mesh, Vector3 } from "three";
import { expect, it } from "vitest";
import { autoEnabled, bestSupport, candidates, Support } from "./orientation";

it("uses the same placement preference for both STEP extensions", () => {
  const prefs = { automatic: true, stl: true, obj: true, "3mf": false, step: true };
  expect(autoEnabled("assembly.STEP", prefs)).toBe(true);
  expect(autoEnabled("assembly.stp", prefs)).toBe(true);
  expect(autoEnabled("assembly.stp", { ...prefs, step: false })).toBe(false);
  expect(autoEnabled("assembly.step", { ...prefs, automatic: false })).toBe(false);
});
import { alignFace } from "./placement";

it("respects per-format and global preferences", () => {
  const prefs = { automatic: true, stl: true, obj: true, "3mf": false };
  expect(autoEnabled("part.STL", prefs)).toBe(true);
  expect(autoEnabled("part.obj", prefs)).toBe(true);
  expect(autoEnabled("plate.3MF", prefs)).toBe(false);
  expect(autoEnabled("part.obj", { ...prefs, automatic: false })).toBe(false);
});

it("chooses the largest tilted base and grounds all vertices without editing the file data", () => {
  const mesh = new Mesh(new BoxGeometry(2, 8, 10).toNonIndexed().rotateY(0.7));
  const p = mesh.geometry.getAttribute("position").array as Float32Array;
  const original = p.slice();
  const options = candidates(p).map(n => new Support(n, 1e-5));
  for (const option of options) {
    option.scan(p.subarray(0, 18));
    option.scan(p.subarray(18));
  }
  const best = bestSupport(options);
  expect(best.area).toBeCloseTo(80);
  alignFace(mesh, best.normal, best.depth, true);
  mesh.updateMatrixWorld();
  const heights = [];
  for (let i = 0; i < p.length; i += 3) {
    heights.push(new Vector3().fromArray(p, i).applyMatrix4(mesh.matrixWorld).z);
  }
  expect(Math.min(...heights)).toBeCloseTo(0);
  expect(Math.max(...heights)).toBeCloseTo(2);
  expect(p).toEqual(original);
});

it("preserves the starting angle for equal bases", () => {
  const p = new BoxGeometry().toNonIndexed().getAttribute("position").array as Float32Array;
  const options = candidates(p).map(n => new Support(n, 1e-6));
  options.forEach(option => option.scan(p));
  expect(bestSupport(options).normal.z).toBe(-1);
});

it("uses the whole plate when aligning a selected face", () => {
  const support = new Support(new Vector3(1,0,0), 1e-6);
  support.scan(new Float32Array([1,0,0, 1,1,0, 1,0,1]));
  support.scan(new Float32Array([4,0,0, 3,1,0, 3,0,1]));
  expect(support.area).toBe(0);
  expect(support.depth).toBe(4);
  const mesh = new Mesh();
  alignFace(mesh, support.normal, support.depth, false);
  expect(support.normal.clone().applyQuaternion(mesh.quaternion).z).toBeCloseTo(-1);
  expect(mesh.position.z).toBe(0);
});
