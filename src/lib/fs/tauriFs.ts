import { invoke } from "@tauri-apps/api/core";
import type { FileNode } from "../3d/types";

const isTauri =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export async function listDirectory(path: string): Promise<FileNode[]> {
  if (!isTauri) {
    // Browser dev fallback: empty (tests / vite dev without Tauri still work)
    return [];
  }
  return invoke<FileNode[]>("list_directory", { path });
}

export async function readModelBytes(path: string): Promise<Uint8Array> {
  if (!isTauri) throw new Error("Tauri runtime required to read files");
  const data = await invoke<ArrayBuffer>("read_model_bytes", { path });
  return new Uint8Array(data);
}

export async function getFileInfo(path: string): Promise<{ size: number; extension: string }> {
  if (!isTauri) throw new Error("Tauri runtime required");
  return invoke("get_file_info", { path });
}
