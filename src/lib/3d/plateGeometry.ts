import * as THREE from "three";
import type { MeshData } from "./types";

// Budget CPU geometry buffers. WebGL may keep its own copy of these buffers.
const CACHE_BYTES = 128 * 1024 * 1024;

export function preparePlateGeometry(mesh: MeshData) {
  const geometry = new THREE.BufferGeometry();
  // The native packet and its attribute views are immutable after decoding.
  geometry.setAttribute("position", new THREE.BufferAttribute(mesh.positions, 3));
  if (mesh.colors) geometry.setAttribute("color", new THREE.BufferAttribute(mesh.colors, 3));
  if (mesh.uvs) geometry.setAttribute("uv", new THREE.BufferAttribute(mesh.uvs, 2));
  if (mesh.normals) geometry.setAttribute("normal", new THREE.BufferAttribute(mesh.normals, 3));
  else geometry.computeVertexNormals();
  geometry.boundingBox = new THREE.Box3(
    new THREE.Vector3(...mesh.bboxMin),
    new THREE.Vector3(...mesh.bboxMax),
  );
  // A conservative sphere avoids another full vertex scan on the first render.
  geometry.boundingSphere = geometry.boundingBox.getBoundingSphere(new THREE.Sphere());
  return geometry;
}

export class PlateGeometryCache {
  private entries = new Map<number, { mesh: MeshData; geometry: THREE.BufferGeometry; bytes: number }>();
  private bytes = 0;
  private prefetchedIndex: number | undefined;

  constructor(private readonly budget = CACHE_BYTES) {}

  usage(index: number) {
    return { geometry: this.entries.get(index)?.bytes ?? 0, cache: this.bytes, budget: this.budget };
  }

  get remainingBytes() {
    return Math.max(0, this.budget - this.bytes);
  }

  peek(index: number) {
    return this.entries.get(index)?.mesh;
  }

  get(index: number) {
    const entry = this.entries.get(index);
    if (entry) {
      if (this.prefetchedIndex === index) this.prefetchedIndex = undefined;
      this.entries.delete(index);
      this.entries.set(index, entry);
    }
    return entry;
  }

  add(index: number, mesh: MeshData) {
    const geometry = preparePlateGeometry(mesh);
    const buffers = new Set(Object.values(geometry.attributes).map((attribute) => attribute.array.buffer));
    const bytes = [...buffers].reduce((sum, buffer) => sum + buffer.byteLength, 0);
    const entry = { mesh, geometry, bytes };
    this.remove(index);
    this.entries.set(index, entry);
    this.bytes += bytes;
    return entry;
  }

  prefetch(index: number, mesh: MeshData) {
    const buffers = new Set([mesh.positions.buffer, mesh.colors?.buffer, mesh.uvs?.buffer, mesh.normals?.buffer]);
    const bytes = [...buffers].reduce((sum, buffer) => sum + (buffer?.byteLength ?? 0), 0)
      + (mesh.normals ? 0 : mesh.positions.byteLength);
    if (bytes <= this.remainingBytes) {
      this.add(index, mesh);
      this.prefetchedIndex = index;
    }
  }

  discardPrefetchExcept(index: number) {
    if (this.prefetchedIndex !== undefined && this.prefetchedIndex !== index) {
      this.remove(this.prefetchedIndex);
    }
  }

  trim(active: number) {
    for (const index of this.entries.keys()) {
      if (this.bytes <= this.budget) break;
      // A single oversized plate can still be displayed.
      if (index !== active) this.remove(index);
    }
  }

  retainOnly(index: number) {
    for (const key of this.entries.keys()) if (key !== index) this.remove(key);
  }

  clear() {
    for (const index of this.entries.keys()) this.remove(index);
  }

  private remove(index: number) {
    const entry = this.entries.get(index);
    if (!entry) return;
    entry.geometry.dispose();
    if (this.prefetchedIndex === index) this.prefetchedIndex = undefined;
    this.bytes -= entry.bytes;
    this.entries.delete(index);
  }
}
