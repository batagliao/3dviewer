import { Vector3 } from "three";

export function autoEnabled(path: string, prefs: { automatic: boolean; stl: boolean; obj: boolean; step?: boolean; "3mf": boolean }) {
  const ext = path.split(".").pop()?.toLowerCase();
  if (ext === "step" || ext === "stp") return prefs.automatic && prefs.step === true;
  return prefs.automatic && (ext === "stl" || ext === "obj" || ext === "3mf") && prefs[ext];
}

// Use a bounded sample only to nominate planes. Score actual contact over the full mesh.
export function candidates(sample: Float32Array) {
  const normals = new Map<string, { normal: Vector3; area: number }>();
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  for (let i = 0; i < sample.length; i += 9) {
    a.fromArray(sample, i);
    b.fromArray(sample, i + 3).sub(a);
    c.fromArray(sample, i + 6).sub(a);
    b.cross(c);
    const area = b.length();
    if (!area) continue;
    b.normalize();
    const key = b.toArray().map(x => Math.round(x * 1000)).join(",");
    const group = normals.get(key);
    if (group) group.area += area;
    else normals.set(key, { normal: b.clone(), area });
  }
  const result = [new Vector3(0, 0, -1), new Vector3(0, 0, 1)];
  for (const { normal } of [...normals.values()].sort((a,b) => b.area - a.area)) {
    if (result.every(n => n.dot(normal) < 1 - 1e-10)) result.push(normal);
    if (result.length === 12) break;
  }
  return result;
}

export class Support {
  depth = -Infinity;
  area = 0;
  constructor(public normal: Vector3, private tolerance: number) {}

  scan(p: Float32Array) {
    const { x, y, z } = this.normal;
    const eps = this.tolerance;
    for (let i = 0; i < p.length; i += 9) {
      const a = x*p[i] + y*p[i+1] + z*p[i+2];
      const b = x*p[i+3] + y*p[i+4] + z*p[i+5];
      const c = x*p[i+6] + y*p[i+7] + z*p[i+8];
      const far = Math.max(a,b,c);
      if (far > this.depth + eps) this.area = 0;
      this.depth = Math.max(far, this.depth);
      if (Math.min(a,b,c) < this.depth - eps) continue;
      const u = p[i+3]-p[i], v = p[i+4]-p[i+1], w = p[i+5]-p[i+2];
      const r = p[i+6]-p[i], s = p[i+7]-p[i+1], t = p[i+8]-p[i+2];
      this.area += Math.abs(x*(v*t-w*s) + y*(w*r-u*t) + z*(u*s-v*r)) / 2;
    }
  }
}

export function bestSupport(options: Support[]) {
  // Favor the original orientation when contact areas are effectively tied.
  return options.reduce((best, next) => next.area > best.area * 1.001 ? next : best);
}
