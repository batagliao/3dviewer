<script lang="ts">
  import { open } from "@tauri-apps/plugin-dialog";
  import { selectedPath, fileTree, filter, rootPath, status } from "../lib/stores/app";
  import { listDirectory } from "../lib/fs/tauriFs";
  import type { FileNode } from "../lib/3d/types";
  import { sortNodes, collapseFolders } from "../lib/fs/tree";
  import FileIcon from "./FileIcon.svelte";
  import FolderIcon from "./FolderIcon.svelte";

  export let resetFocus: () => void;
  let refreshing = false;
  let refreshError = "";

  async function choose(folder: boolean) {
    try {
      const path = await open(folder ? { directory: true } :
        { filters: [{ name: "Modelos 3D", extensions: ["stl", "obj", "3mf"] }] });
      if (typeof path !== "string") return;
      if (folder) {
        const nodes = await listDirectory(path);
        refreshError = "";
        resetFocus();
        rootPath.set(path);
        fileTree.set(sortNodes(nodes));
        filter.set("");
        selectedPath.set(null);
      } else {
        selectedPath.set(path);
      }
    } catch (error) {
      status.set({ state: "error", message: String(error) });
    }
  }

  async function refresh() {
    if (!$rootPath || refreshing) return;
    refreshing = true;
    refreshError = "";
    const root = $rootPath;
    const listings = new Map<string, FileNode[]>();
    // Only revisit directories already loaded by the user, including filtered ones.
    async function read(path: string, previous: FileNode[]) {
      const nodes = sortNodes(await listDirectory(path));
      listings.set(path, nodes);
      const folders = new Set(nodes.filter(n => n.isDir).map(n => n.path));
      for (const dir of previous) {
        if (dir.loaded && folders.has(dir.path)) await read(dir.path, dir.children ?? []);
      }
    }
    function merge(path: string, previous: FileNode[]): FileNode[] {
      const old = new Map(previous.map(n => [n.path, n]));
      return (listings.get(path) ?? previous).map(node => {
        const dir = old.get(node.path);
        if (!node.isDir || !dir?.loaded) return node;
        return { ...dir, children: merge(dir.path, dir.children ?? []) };
      });
    }
    try {
      await read(root, $fileTree);
      if ($rootPath === root) fileTree.update(tree => merge(root, tree));
    } catch (error) {
      if ($rootPath === root) refreshError = "Falha ao atualizar: " + String(error);
    } finally {
      refreshing = false;
    }
  }

  function collapse() {
    filter.set("");
    resetFocus();
    fileTree.update(collapseFolders);
  }
</script>

<header aria-label="Explorador de modelos">
  <button title="Abrir pasta" aria-label="Abrir pasta" on:click={() => choose(true)}>
    <FolderIcon size={16} /><span>Abrir pasta</span>
  </button>
  <button title="Abrir arquivo" aria-label="Abrir arquivo" on:click={() => choose(false)}>
    <FileIcon size={16} /><span>Abrir arquivo</span>
  </button>
  <button class="refresh" title="Atualizar lista" aria-label="Atualizar lista" disabled={!$rootPath || refreshing}
    aria-busy={refreshing} on:click={refresh}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10a8 8 0 1 0 -2 8 M20 4v6h-6"/></svg>
  </button>
  <button title="Recolher pastas" aria-label="Recolher pastas" disabled={!$fileTree.length} on:click={collapse}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3h12v12 M4 7h12v13H4Z M7 13.5h6"/></svg>
  </button>
</header>
{#if refreshError}<p role="alert">{refreshError}</p>{/if}
