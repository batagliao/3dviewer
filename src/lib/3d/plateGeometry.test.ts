import { describe, expect, it, vi } from "vitest";
import { PlateGeometryCache } from "./plateGeometry";
import type { MeshData } from "./types";

function triangle(): MeshData {
  return {
    positions: new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0]),
    triangleCount: 1,
    vertexCount: 3,
    bboxMin: [-1, -1, 0],
    bboxMax: [1, 1, 0],
    hasUvs: false,
    sourceFormat: "3mf",
  };
}

describe("PlateGeometryCache", () => {
  it("separates active buffers from the whole cache and releases inactive plates", () => {
    const cache = new PlateGeometryCache(144);
    cache.add(0, triangle());
    cache.add(1, triangle());
    expect(cache.usage(1)).toEqual({ geometry: 72, cache: 144, budget: 144 });
    cache.retainOnly(1);
    expect(cache.usage(1)).toEqual({ geometry: 72, cache: 72, budget: 144 });
    expect(cache.peek(0)).toBeUndefined();
  });

  it("uses spare space for prefetch, discarding unused speculation on a different selection", () => {
    const cache = new PlateGeometryCache(144);
    const active = cache.add(0, triangle());
    cache.prefetch(1, triangle());
    const speculative = cache.peek(1);
    expect(speculative).toBeDefined();
    cache.prefetch(2, triangle());
    expect(cache.peek(2)).toBeUndefined();
    cache.discardPrefetchExcept(2);
    expect(cache.peek(1)).toBeUndefined();
    expect(cache.get(0)).toBe(active);

    cache.prefetch(1, triangle());
    expect(cache.get(1)).toBeDefined();
    cache.discardPrefetchExcept(0);
    expect(cache.peek(1)).toBeDefined();
  });

  it("shares decoded positions and evicts the least recently viewed inactive geometry", () => {
    const cache = new PlateGeometryCache(144); // Two 72-byte triangles.
    const mesh = triangle();
    const first = cache.add(0, mesh);
    expect(first.geometry.getAttribute("position").array).toBe(mesh.positions);
    expect(first.geometry.boundingBox?.max.toArray()).toEqual(mesh.bboxMax);
    const evicted = vi.spyOn(cache.add(1, triangle()).geometry, "dispose");
    expect(cache.get(0)).toBe(first);
    cache.add(2, triangle());
    cache.trim(2);
    expect(cache.peek(1)).toBeUndefined();
    expect(evicted).toHaveBeenCalledOnce();
    expect(cache.get(0)).toBe(first);
    expect(cache.get(2)).toBeDefined();
  });

  it("allows a single oversized active plate and disposes it on close", () => {
    const cache = new PlateGeometryCache(1);
    const first = vi.spyOn(cache.add(0, triangle()).geometry, "dispose");
    const active = vi.spyOn(cache.add(1, triangle()).geometry, "dispose");
    cache.trim(1);
    expect(first).toHaveBeenCalledOnce();
    expect(active).not.toHaveBeenCalled();
    cache.clear();
    expect(active).toHaveBeenCalledOnce();
  });
});
