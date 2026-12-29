import { describe, expect, it } from "vitest";
import { decodeNativeMesh } from "./nativeLoader";

function packet(overrides: Record<string, unknown> = {}) {
  const header = {
    sourceFormat: "3mf", fileSize: 42,
    bboxMin: [-1, -1, 0], bboxMax: [1, 1, 0],
    positionsLength: 9, uvsLength: 6,
    plates: [{ id: "1", name: "First" }],
    ...overrides
  };
  const encoded = new TextEncoder().encode(JSON.stringify(header));
  const start = Math.ceil((4 + encoded.length) / 4) * 4;
  const buffer = new ArrayBuffer(start + (15 + Number(overrides.colorsLength ?? 0)) * 4);
  new DataView(buffer).setUint32(0, encoded.length, true);
  new Uint8Array(buffer, 4, encoded.length).set(encoded);
  new Float32Array(buffer, start, 15).set([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1]);
  return buffer;
}

describe("native mesh response", () => {
  it("decodes metadata and geometry without copying", () => {
    const buffer = packet();
    const result = decodeNativeMesh(buffer);
    expect(result.mesh.positions.buffer).toBe(buffer);
    expect(result.mesh.uvs?.buffer).toBe(buffer);
    expect(result.mesh.triangleCount).toBe(1);
    expect(result.mesh.hasUvs).toBe(true);
    expect(result.plates[0].name).toBe("First");
  });

  it("keeps vertex colors aligned after UVs", () => {
    const buffer = packet({ colorsLength: 9 });
    const { mesh } = decodeNativeMesh(buffer);
    expect(mesh.colors?.buffer).toBe(buffer);
    expect(mesh.colors?.byteOffset).toBe(buffer.byteLength - 36);
    expect(() => decodeNativeMesh(packet({ colorsLength: 3 }))).toThrow("Invalid model response");
  });

  it("rejects truncated and inconsistent responses", () => {
    expect(() => decodeNativeMesh(new ArrayBuffer(3))).toThrow("Invalid model response");
    expect(() => decodeNativeMesh(packet({ positionsLength: 99 }))).toThrow("Invalid model response");
    expect(() => decodeNativeMesh(packet({ uvsLength: 2 }))).toThrow("Invalid model response");
  });
});
