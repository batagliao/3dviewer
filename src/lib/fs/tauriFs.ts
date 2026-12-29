import { invoke } from "@tauri-apps/api/core";
import type { FileNode } from "../3d/types";

const isTauri =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export async function listDirectory(path: string, scanning = false): Promise<FileNode[]> {
  if (!isTauri) {
    // Browser dev fallback: empty (tests / vite dev without Tauri still work)
    return [];
  }
  return invoke<FileNode[]>("list_directory", { path, scanning });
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

export async function scanFolders(root: string, signal: AbortSignal): Promise<FileNode[]> {
  const tree = await listDirectory(root, true);
  const pending = tree.filter(node => node.isDir);
  while (pending.length && !signal.aborted) {
    const folder = pending.pop()!;
    try {
      folder.children = await listDirectory(folder.path, true);
      for (const child of folder.children) if (child.isDir) pending.push(child);
    } catch {
      // A subfolder can be inaccessible or disappear during the scan.
      continue;
    }
  }
  return tree;
}
