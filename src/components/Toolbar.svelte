<script lang="ts">
  import { open } from "@tauri-apps/plugin-dialog";
  import { selectedPath, fileTree, filter, rootPath, status, modal } from "../lib/stores/app";
  import { listDirectory } from "../lib/fs/tauriFs";
  import { sortNodes } from "../lib/fs/tree";
  import FileIcon from "./FileIcon.svelte";
  import FolderIcon from "./FolderIcon.svelte";

  async function choose(folder: boolean) {
    try {
      const path = await open(folder ? { directory: true } :
        { filters: [{ name: "Modelos 3D", extensions: ["stl", "obj", "3mf"] }] });
      if (typeof path !== "string") return;
      if (folder) {
        const nodes = await listDirectory(path);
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
</script>

<header>
  <FileIcon size={26} /><strong>3D Viewer</strong>
  <button class="primary" on:click={() => choose(true)}><FolderIcon size={18} />Abrir pasta</button>
  <button on:click={() => choose(false)}><FileIcon size={18} />Abrir arquivo</button>
  <button class="settings" title="Preferências" aria-label="Preferências" on:click={() => modal.set("settings")}>
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 6h3m4 0h11M3 12h11m4 0h3M3 18h5m4 0h9"/>
      <circle cx="8" cy="6" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="10" cy="18" r="2"/>
    </svg>
  </button>
</header>
