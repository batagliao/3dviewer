<script lang="ts">
  import { t } from "../lib/i18n";
  import { open } from "@tauri-apps/plugin-dialog";
  import { openExplicitFile, selectedPath, fileTree, filter, rootPath, status } from "../lib/stores/app";
  import { folderWarning } from "../lib/fs/lastFolder";
  import { listDirectory } from "../lib/fs/tauriFs";
  import type { FileNode } from "../lib/3d/types";
  import { sortNodes, collapseFolders } from "../lib/fs/tree";
  import { recentFiles, recentFolders } from "../lib/fs/recentFolders";
  import { basename } from "../lib/ui/preferences";
  import FileIcon from "./FileIcon.svelte";
  import FolderIcon from "./FolderIcon.svelte";

  export let resetFocus: () => void;
  let refreshing = false;
  let refreshError: ((m: typeof $t) => string) | null = null;

  let folderTrigger: HTMLButtonElement;
  let fileTrigger: HTMLButtonElement;
  let files = false;
  $: history = files ? recentFiles : recentFolders;
  $: label = files ? $t.recentFiles : $t.recentFolders;
  $: trigger = files ? fileTrigger : folderTrigger;

  function toggleHistory(showFiles: boolean) {
    expanded = !expanded || files !== showFiles;
    files = showFiles;
  }

  function openFile(path: string) {
    if (expanded) trigger.focus();
    expanded = false;
    request++;
    refreshError = null;
    openExplicitFile(path);
  }
  let menu: HTMLDivElement | undefined;
  let expanded = false;
  let request = 0;

  function dismiss(event: Event) {
    const target = event.target as Node;
    if (!folderTrigger.contains(target) && !fileTrigger.contains(target) && !menu?.contains(target)) expanded = false;
  }

  function escape(event: KeyboardEvent) {
    if (expanded && event.key === "Escape") {
      event.preventDefault();
      expanded = false;
      trigger.focus();
    }
  }

  async function openFolder(path: string) {
    const id = ++request;
    if (expanded) trigger.focus();
    expanded = false;
    refreshError = null;
    try {
      const nodes = await listDirectory(path);
      if (id !== request) return;
      resetFocus();
      rootPath.set(path);
      fileTree.set(sortNodes(nodes));
      filter.set("");
      selectedPath.set(null);
      recentFolders.visit(path);
    } catch {
      if (id === request) refreshError = m => m.folderError + " " + basename(path) + ".";
    }
  }

  async function choose(folder: boolean) {
    try {
      const path = await open(folder ? { directory: true } :
        { filters: [{ name: $t.models3d, extensions: ["stl", "obj", "3mf", "step", "stp"] }] });
      if (typeof path !== "string") return;
      if (folder) {
        await openFolder(path);
      } else {
        openFile(path);
      }
    } catch (error) {
      status.set({ state: "error", message: String(error) });
    }
  }

  async function refresh() {
    if (!$rootPath || refreshing) return;
    refreshing = true;
    refreshError = null;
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
      if ($rootPath === root) refreshError = m => m.refreshError + ": " + String(error);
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

<svelte:window on:pointerdown={dismiss} on:focusin={dismiss} on:keydown={escape} />

<header aria-label={$t.explorer}>
  <button aria-label={$t.openFolder} on:click={() => choose(true)}>
    <FolderIcon size={16} /><span>{$t.openFolder}</span>
  </button>
  <button class="recent-toggle" bind:this={folderTrigger} aria-label={$t.recentFolders}
    aria-expanded={expanded && !files} on:click={() => toggleHistory(false)}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
  </button>
  <button aria-label={$t.openFile} on:click={() => choose(false)}>
    <FileIcon size={16} /><span>{$t.openFile}</span>
  </button>
  <button class="recent-toggle" bind:this={fileTrigger} aria-label={$t.recentFiles}
    aria-expanded={expanded && files} on:click={() => toggleHistory(true)}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
  </button>
  <button class="refresh" aria-label={$t.refresh} disabled={!$rootPath || refreshing}
    aria-busy={refreshing} on:click={refresh}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10a8 8 0 1 0 -2 8 M20 4v6h-6"/></svg>
  </button>
  <button aria-label={$t.collapse} disabled={!$fileTree.length} on:click={collapse}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3h12v12 M4 7h12v13H4Z M7 13.5h6"/></svg>
  </button>
</header>
{#if expanded}
  <div class="recent" bind:this={menu} role="group" aria-label={label}>
    <strong>{label}</strong>
    {#each $history as item (item.path)}
      <div class="entry">
        <button class="path" title={item.path} on:click={() => files ? openFile(item.path) : openFolder(item.path)}>
          {#if files}<FileIcon size={16} />{:else}<FolderIcon size={16} />{/if}
          <span>{basename(item.path)}<small>{item.path}</small></span>
        </button>
        <button aria-label={(item.pinned ? $t.unpin : $t.pin) + " " + item.path}
          aria-pressed={item.pinned} on:click={() => history.toggle(item.path)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9L7.5 14 3 9.6l6.2-.9Z"/></svg>
        </button>
        <button aria-label={$t.remove + " " + item.path} on:click={() => history.remove(item.path)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6"/></svg>
        </button>
      </div>
    {:else}
      <p>{files ? $t.noFiles : $t.noFolders}</p>
    {/each}
    {#if $history.length}
      <button class="clear" on:click={history.clear}>{$t.clear}</button>
    {/if}
  </div>
{/if}
{#if $folderWarning}<p role="status">{$t[$folderWarning]}</p>{/if}
{#if refreshError}<p role="alert">{refreshError($t)}</p>{/if}

<style>
  header .recent-toggle { width:20px; padding:0; margin-left:-2px; color:var(--dim) }
  header .recent-toggle svg { width:14px; height:14px }
  header .recent-toggle[aria-expanded="true"] { color:var(--accent); background:var(--hover) }
  .recent { position:fixed; top:43px; left:6px; z-index:8; width:min(350px,calc(100vw - 12px)); max-height:min(580px,calc(100vh - 96px)); overflow:auto; background:var(--panel); border:1px solid var(--border); border-radius:10px; padding:6px; box-shadow:0 8px 24px #0004 }
  strong, .recent p { display:block; margin:7px 9px; font-size:13px }
  .entry { display:flex; align-items:center }
  .entry button { padding:7px; font-size:13px }
  .path { flex:1; min-width:0; justify-content:flex-start; text-align:left }
  .path span, small { display:block; overflow:hidden; text-overflow:ellipsis }
  small { margin-top:2px; color:var(--dim); font-size:12px }
  [aria-pressed="true"] svg { color:var(--accent); fill:currentColor }
  .clear { width:100%; border-top:1px solid var(--border); font-size:13px }
</style>
