<script lang="ts">
  import { toolbarTips } from "./lib/ui/toolbarTips";
  import { onMount } from "svelte";
  import LeftTree from "./components/LeftTree.svelte";
  import Viewport from "./components/Viewport.svelte";
  import PanelResizer from "./components/PanelResizer.svelte";
  import StatusBar from "./components/StatusBar.svelte";
  import Dialogs from "./components/Dialogs.svelte";
  import { panelWidths, modal } from "./lib/stores/app";
  import { setupPreferences, canUseShortcut } from "./lib/ui/preferences";

  let mainEl: HTMLDivElement;
  onMount(setupPreferences);

  function keydown(e: KeyboardEvent) {
    if (canUseShortcut(e) && e.key === "?") {
      e.preventDefault();
      modal.set("help");
    }
  }
</script>

<svelte:window on:keydown={keydown} />
<div class="app" use:toolbarTips>
  <div class="main" style:--width={$panelWidths.left + 'px'} bind:this={mainEl}>
    <LeftTree />
    <PanelResizer side="left" container={mainEl} />
    <Viewport />
  </div>
  <StatusBar />
  <Dialogs />
</div>
