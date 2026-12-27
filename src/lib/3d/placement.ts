import { Vector3, type Box3, type Mesh } from "three";

/** Place the unrotated plate on Z=0 without modifying shared geometry. */
export function placeOnBed(mesh: Mesh, localBounds: Box3) {
  mesh.position.z = -localBounds.min.z;
}

export function alignFace(mesh: Mesh, normal: Vector3, depth: number, bed: boolean) {
  mesh.quaternion.setFromUnitVectors(normal, new Vector3(0, 0, -1));
  mesh.position.z = bed ? depth : 0;
}

export function analyze(mesh: Mesh, face: Vector3 | undefined,
  done: (normal: Vector3, depth: number) => void, fail: () => void) {
  const p = mesh.geometry.getAttribute("position").array as Float32Array;
  const tolerance = mesh.geometry.boundingBox!.getSize(new Vector3()).length() * 1e-6;
  let worker: Worker | undefined;
  let cancelled = false;
  const frame = requestAnimationFrame(() => {
    try {
      worker = new Worker(new URL("./orientation.worker.ts", import.meta.url), { type: "module" });
      let offset = 0;
      worker.onerror = () => { if (!cancelled) fail(); };
      worker.onmessage = ({ data }) => {
        if (cancelled) return;
        if (data) {
          done(new Vector3().fromArray(data.normal), data.depth);
          return;
        }
        // Keep only one extra block in flight. Never detach the cached native buffer.
        const chunk = p.slice(offset, offset + 9 * 32768);
        offset += chunk.length;
        worker!.postMessage({ chunk, last: offset === p.length }, [chunk.buffer]);
      };
      if (face) worker.postMessage({ normal: face.toArray(), tolerance });
      else {
        const count = Math.min(p.length / 9, 8192);
        const sample = new Float32Array(count * 9);
        for (let i = 0; i < count; i++) {
          const start = Math.floor(i * (p.length / 9) / count) * 9;
          sample.set(p.subarray(start, start + 9), i * 9);
        }
        worker.postMessage({ sample, tolerance }, [sample.buffer]);
      }
    } catch { fail(); }
  });
  return () => {
    cancelled = true;
    cancelAnimationFrame(frame);
    worker?.terminate();
  };
}
