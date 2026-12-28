<script lang="ts">
  import { invoke, isTauri } from "@tauri-apps/api/core";
  import { get } from "svelte/store";
  import { toolbarTips } from "./lib/ui/toolbarTips";
  import { onMount } from "svelte";
  import LeftTree from "./components/LeftTree.svelte";
  import Viewport from "./components/Viewport.svelte";
  import PanelResizer from "./components/PanelResizer.svelte";
  import StatusBar from "./components/StatusBar.svelte";
  import Dialogs from "./components/Dialogs.svelte";
  import { panelWidths, modal, modelSelection, openExplicitFile } from "./lib/stores/app";
  import { setupPreferences, canUseShortcut } from "./lib/ui/preferences";

  import { setupLastFolder } from "./lib/fs/lastFolder";

  let mainEl: HTMLDivElement;
  onMount(setupPreferences);
  onMount(() => {
    if (!isTauri()) return setupLastFolder();
    const initial = get(modelSelection);
    let disposed = false;
    let stop: (() => void) | undefined;
    void invoke<string | null>("startup_model").catch(() => null).then(path => {
      if (disposed) return;
      stop = setupLastFolder();
      if (path && get(modelSelection) === initial) openExplicitFile(path);
    });
    return () => { disposed = true; stop?.(); };
  });

  function contextMenu(event: MouseEvent) {
    // Keep the editing menu for text fields such as the model filter.
    if (event.target instanceof Element && event.target.matches(":read-write")) return;
    event.preventDefault();
  }

  function keydown(e: KeyboardEvent) {
    if (canUseShortcut(e) && e.key === "?") {
      e.preventDefault();
      modal.set("help");
    }
  }
</script>

<svelte:window on:keydown={keydown} on:contextmenu={contextMenu} />
<div class="app" use:toolbarTips>
  <div class="main" style:--width={$panelWidths.left + 'px'} bind:this={mainEl}>
    <LeftTree />
    <PanelResizer side="left" container={mainEl} />
    <Viewport />
  </div>
  <StatusBar />
  <Dialogs />
</div>
