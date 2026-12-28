import { get, writable } from "svelte/store";
import { fileTree, startup, rootPath, selectedPath } from "../stores/app";
import { listDirectory } from "./tauriFs";
import { recentFolders } from "./recentFolders";
import { sortNodes } from "./tree";

const key = "meshpeek.lastFolder";
export const folderWarning = writable("");

export function setupLastFolder() {
  let pending = true;
  const stopRoot = rootPath.subscribe(path => {
    if (!path) return;
    pending = false;
    folderWarning.set("");
    try { localStorage.setItem(key, path); } catch { /* Session only. */ }
  });
  const stopSelection = selectedPath.subscribe(path => {
    if (path) pending = false;
  });

  async function restore() {
    const { mode, folder } = get(startup);
    if (!pending || mode === "none") return;
    let path: string | null = folder;
    if (mode === "last") {
      try { path = localStorage.getItem(key); } catch { return; }
    }
    if (!path) return;
    try {
      const nodes = await listDirectory(path);
      if (!pending) return;
      fileTree.set(sortNodes(nodes));
      rootPath.set(path);
      recentFolders.visit(path);
    } catch {
      if (pending) folderWarning.set(mode === "fixed"
        ? "Não foi possível abrir a pasta fixa."
        : "Não foi possível abrir a última pasta.");
    }
  }

  void restore();
  return () => {
    pending = false;
    stopRoot();
    stopSelection();
  };
}
