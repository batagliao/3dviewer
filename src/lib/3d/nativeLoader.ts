import { invoke } from "@tauri-apps/api/core";
import type { MeshData } from "./types";

interface Header {
  sourceFormat: string;
  fileSize: number;
  bboxMin: [number, number, number];
  bboxMax: [number, number, number];
  positionsLength: number;
  colorsLength?: number;
  uvsLength: number;
  plates: Array<{ id: string; name: string }>;
}

export interface NativeMesh {
  mesh: MeshData;
  fileSize: number;
  plates: Array<{ id: string; name: string }>;
}

/** Decode the Rust binary IPC response without copying its float arrays. */
export function decodeNativeMesh(buffer: ArrayBuffer): NativeMesh {
  if (buffer.byteLength < 4) throw new Error("Invalid model response");
  const headerLength = new DataView(buffer).getUint32(0, true);
  const headerEnd = 4 + headerLength;
  const dataOffset = Math.ceil(headerEnd / 4) * 4;
  if (headerEnd > buffer.byteLength || dataOffset > buffer.byteLength) throw new Error("Invalid model response header");
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, headerLength))) as Header;
  const { positionsLength, uvsLength, colorsLength = 0 } = header;
  if (!Number.isSafeInteger(positionsLength) || positionsLength <= 0 || positionsLength % 9 !== 0 ||
      !Number.isSafeInteger(uvsLength) || uvsLength < 0 ||
      (uvsLength !== 0 && uvsLength !== positionsLength / 3 * 2) ||
      (colorsLength !== 0 && colorsLength !== positionsLength) ||
      dataOffset + (positionsLength + uvsLength + colorsLength) * 4 !== buffer.byteLength ||
      !Array.isArray(header.plates)) {
    throw new Error("Invalid model response geometry");
  }
  const positions = new Float32Array(buffer, dataOffset, positionsLength);
  const uvs = uvsLength ? new Float32Array(buffer, dataOffset + positionsLength * 4, uvsLength) : undefined;
  return {
    mesh: {
      positions,
      colors: colorsLength ? new Float32Array(buffer, dataOffset + (positionsLength + uvsLength) * 4, colorsLength) : undefined,
      uvs,
      triangleCount: positionsLength / 9,
      vertexCount: positionsLength / 3,
      bboxMin: header.bboxMin,
      bboxMax: header.bboxMax,
      hasUvs: !!uvs,
      sourceFormat: header.sourceFormat
    },
    fileSize: header.fileSize,
    plates: header.plates
  };
}

export async function beginNativeModel(path: string, sessionId: string): Promise<NativeMesh> {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
    throw new Error("Tauri runtime required to read files");
  }
  const buffer = await invoke<ArrayBuffer>("begin_model_load", { path, sessionId });
  return decodeNativeMesh(buffer);
}

export async function loadNativePlate(
  sessionId: string, index: number, prefetch?: { id: number; budgetBytes: number },
): Promise<NativeMesh> {
  const buffer = await invoke<ArrayBuffer>("load_model_plate", { sessionId, index, prefetch });
  return decodeNativeMesh(buffer);
}

export function cancelNativePrefetch(sessionId: string, id: number): Promise<void> {
  return invoke("cancel_model_prefetch", { sessionId, id });
}

export async function closeNativeModel(sessionId: string): Promise<void> {
  await invoke("close_model_session", { sessionId });
}
