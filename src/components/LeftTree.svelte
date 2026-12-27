<script lang="ts">
  import Toolbar from "./Toolbar.svelte";
  import FileIcon from "./FileIcon.svelte";
  import FolderIcon from "./FolderIcon.svelte";
  import type { FileNode } from "../lib/3d/types";
  import { fileTree, selectedPath, rootPath, status, filter } from "../lib/stores/app";
  import { listDirectory } from "../lib/fs/tauriFs";
  import {
    insertChildren, toggleExpanded, searchTree, visibleNodes, parentPath, firstChildPath
  } from "../lib/fs/tree";
  import { tick } from "svelte";
  import { basename, canUseShortcut } from "../lib/ui/preferences";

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
  $: filtered = searchTree($fileTree, $filter);
  $: rows = visibleNodes(filtered);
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
    if (node.isDir && !$filter.trim()) void expand(node);
  }

  function keydown(e: KeyboardEvent) {
    if (!canUseShortcut(e)) return;
    const key = e.key.toLowerCase();
    const pos = rows.findIndex(n => n.path === cursor);
    const node = rows[pos];
    if (key === "/") search.focus();
    else if (key === "escape") filter.set("");
    else if (["arrowdown", "arrowup", "s", "w"].includes(key)) {
      const down = key === "arrowdown" || key === "s";
      const next = pos < 0 ? (down ? 0 : rows.length - 1) : pos + (down ? 1 : -1);
      select(rows[next]?.path ?? null);
    } else if (node && (key === "arrowleft" || key === "a")) {
      if (node.isDir && node.expanded && !$filter.trim()) void expand(node);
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
  <div class="explorer">
    <label class="search">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="M15 15L21 21"/></svg>
      <input type="search" bind:this={search} bind:value={$filter} placeholder="Filtrar modelos"
        aria-label="Filtrar modelos nas pastas carregadas" title="Busca nas pastas já carregadas"
        on:keydown={e => {
          if (e.key === "Escape") { filter.set(""); search.blur(); e.preventDefault(); }
          else if (e.key === "Enter") { search.blur(); select(rows.find(n => !n.isDir)?.path ?? null); }
        }} />
      <kbd>/</kbd>
    </label>
    <h3 title={$rootPath}>{basename($rootPath) || "Modelos"}</h3>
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
    <div role="tree" aria-label="Arquivos">
      {@render branch(filtered, 0)}
    </div>
    {#if !rows.length}
      <p>{$filter ? "Nenhum resultado nas pastas carregadas." : $rootPath ? "Pasta vazia ou sem modelos compatíveis." : "Abra uma pasta para navegar pelos modelos."}</p>
    {/if}
  </div>
</aside>
