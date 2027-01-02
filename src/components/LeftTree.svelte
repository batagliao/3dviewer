<script lang="ts">
  import { t } from "../lib/i18n";
  import Toolbar from "./Toolbar.svelte";
  import FileIcon from "./FileIcon.svelte";
  import FolderIcon from "./FolderIcon.svelte";
  import type { FileNode } from "../lib/3d/types";
  import { fileTree, selectedPath, rootPath, status, filter } from "../lib/stores/app";
  import { listDirectory, scanFolders } from "../lib/fs/tauriFs";
  import {
    insertChildren, toggleExpanded, SUPPORTED_EXTS, searchTree, visibleNodes, parentPath, firstChildPath
  } from "../lib/fs/tree";
  import { tick, onDestroy } from "svelte";
  import { basename, recursiveSearch, canUseShortcut } from "../lib/ui/preferences";

  // Selecting a dir does not load the viewport.
  async function expand(n: FileNode) {
    if (!n.loaded) {
      try {
        const kids = await listDirectory(n.path);
        fileTree.update((t) => insertChildren(t, n.path, kids));
      } catch (e) {
        status.set({ state: "error", message: String(e instanceof Error ? e.message : e) });
      }
    } else {
      fileTree.update((t) => toggleExpanded(t, n.path));
    }
  }

  let search: HTMLInputElement;
  let folderFocus: string | null = null;
  $: resetFolderFocus($selectedPath, $rootPath);
  function resetFolderFocus(_path: string | null, _root: string) {
    folderFocus = null;
  }
  let extensions: string[] = [];
  function clearFilters() {
    filter.set("");
    extensions = [];
    search.focus();
  }

  let scanned: FileNode[] | null = null;
  let busy = false;
  let cancel = () => {};
  onDestroy(() => cancel());

  function scheduleScan(root: string, enabled: boolean, loaded: FileNode[]) {
    cancel();
    scanned = null;
    busy = enabled && !!root;
    if (!busy) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(async () => {
      try {
        const result = await scanFolders(root, signal);
        if (!signal.aborted) scanned = result;
      } catch (error) {
        if (!signal.aborted) status.set({ state: "error", message: String(error) });
      } finally {
        if (!signal.aborted) busy = false;
      }
    }, 300);
    cancel = () => { clearTimeout(timer); controller.abort(); };
  }

  $: active = !!$filter.trim() || extensions.length > 0;
  // Reuse the same directory scan across terms. Refresh it when the tree reloads.
  $: scheduleScan($rootPath, $recursiveSearch && active, $fileTree);
  $: filtered = searchTree(scanned ?? $fileTree, $filter, extensions, basename($rootPath));
  $: rows = visibleNodes(filtered);
  $: count = active ? rows.reduce((total, node) => node.isDir ? total : total + 1, 0) : 0;
  $: cursor = folderFocus ?? $selectedPath;
  $: tabPath = rows.some(r => r.path === cursor) ? cursor : rows[0]?.path;

  function select(path: string | null) {
    const node = rows.find(n => n.path === path);
    if (!node) return;
    folderFocus = node.isDir ? path : null;
    if (!node.isDir) selectedPath.set(path);
    if (document.activeElement?.matches(".tree-row")) {
      document.querySelector<HTMLElement>(`.tree-row[data-path="${CSS.escape(node.path)}"]`)?.focus();
    }
    void tick().then(() => {
      document.querySelector<HTMLElement>(`.tree-row[data-path="${CSS.escape(node.path)}"]`)?.scrollIntoView?.({ block: "nearest" });
    });
  }

  function clickNode(node: FileNode) {
    select(node.path);
    if (node.isDir && !active) void expand(node);
  }

  function keydown(e: KeyboardEvent) {
    if (!canUseShortcut(e)) return;
    const key = e.key.toLowerCase();
    const pos = rows.findIndex(n => n.path === cursor);
    const node = rows[pos];
    if (key === "/") search.focus();
    else if (key === "escape" && active) clearFilters();
    else if (["arrowdown", "arrowup", "s", "w"].includes(key)) {
      const down = key === "arrowdown" || key === "s";
      const next = pos < 0 ? (down ? 0 : rows.length - 1) : pos + (down ? 1 : -1);
      select(rows[next]?.path ?? null);
    } else if (node && (key === "arrowleft" || key === "a")) {
      if (node.isDir && node.expanded && !active) void expand(node);
      else select(parentPath(filtered, node.path));
    } else if (node?.isDir && (key === "arrowright" || key === "d")) {
      if (!node.expanded) void expand(node);
      else select(firstChildPath(filtered, node.path));
    } else return;
    e.preventDefault();
  }
</script>

<svelte:window on:keydown={keydown} />
<aside>
  <Toolbar resetFocus={() => folderFocus = null} />
  <div class="search-panel">
    <label class="search">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="M15 15L21 21"/></svg>
      <input type="search" bind:this={search} bind:value={$filter} placeholder={$t.filter}
        aria-label={$t.filterLabel} title={$t.filterTip}
        on:keydown={e => {
          if (e.key === "Escape") {
            if (active || $filter) clearFilters();
            else search.blur();
            e.preventDefault();
          }
          else if (e.key === "Enter") { search.blur(); select(rows.find(n => !n.isDir)?.path ?? null); }
        }} />
      <kbd>/</kbd>
    </label>
    <div class="formats">
      <button aria-pressed={!extensions.length} on:click={() => extensions = []}>{$t.allFormats}</button>
      {#each [...SUPPORTED_EXTS].filter(ext => ext !== "stp") as ext}
        <button aria-pressed={extensions.includes(ext)} on:click={() => {
          extensions = extensions.includes(ext) ? extensions.filter(e => e !== ext) : [...extensions, ext];
          if (extensions.length === SUPPORTED_EXTS.size - 1) extensions = [];
        }}>{ext.toUpperCase()}</button>
      {/each}
    </div>
    <label class="recursive"><input type="checkbox" bind:checked={$recursiveSearch} />{$t.recursive}</label>
    {#if active}
      <div class="search-summary">
        <span class="result-count" role="status">
          {#if busy}
            {$t.loading}…
          {:else if count}
            {count} {count === 1 ? $t.result : $t.results}
          {:else}
            {$t.noResults}
          {/if}
        </span>
        <button on:click={clearFilters}>{$t.clearFilters}</button>
      </div>
    {/if}
  </div>
  <div class="explorer">
    <h3 title={$rootPath}>{basename($rootPath) || $t.models}</h3>
    {#snippet branch(nodes: FileNode[], depth: number)}
      {#each nodes as n (n.path)}
        <div class="tree-row" class:selected={$selectedPath === n.path} class:cursor={folderFocus === n.path}
          style:padding-left={(depth * 16 + (n.isDir ? 9 : 30)) + "px"}
          role="treeitem" aria-expanded={n.isDir ? !!n.expanded : undefined}
          aria-level={depth + 1} aria-selected={$selectedPath === n.path}
          data-path={n.path} data-tip={n.name} tabindex={tabPath === n.path ? 0 : -1}
          on:click={() => clickNode(n)} on:keydown={e => { if (e.key === "Enter") clickNode(n); }}>
          {#if n.isDir}
            <svg class="caret" width="13" height="13" viewBox="0 0 13 13" aria-hidden="true">
              <path d="M4.5 2.5 8.5 6.5 4.5 10.5" transform={n.expanded ? "rotate(90 6.5 6.5)" : undefined}
                fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
            <FolderIcon open={!!n.expanded} size={17} />
          {:else}
            <FileIcon ext={n.name.split(".").pop() ?? ""} size={17} />
          {/if}
          <span class="filename">{n.name}</span>
        </div>
        {#if n.isDir && n.expanded && n.children}
          {@render branch(n.children, depth + 1)}
        {/if}
      {/each}
    {/snippet}
    <div role="tree" aria-label={$t.files}>
      {@render branch(filtered, 0)}
    </div>
    {#if !active && !rows.length}
      <p>{$rootPath ? $t.empty : $t.browse}</p>
    {/if}
  </div>
</aside>
