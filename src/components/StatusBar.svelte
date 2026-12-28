<script lang="ts">
  import { t, locale } from "../lib/i18n";
  import { activeMesh, modal, status } from "../lib/stores/app";
  import { meshStats } from "../lib/3d/metrics";

  function openSettings(event: MouseEvent & { currentTarget: HTMLButtonElement }) {
    // Only restore focus to the trigger after keyboard activation.
    if (event.detail > 0) event.currentTarget.blur();
    modal.set("settings");
  }
</script>

<footer>
  <span><kbd>↑</kbd><kbd>↓</kbd> {$t.navigate}</span>
  <span><kbd>{$t.drag}</kbd> {$t.rotate}</span>
  <span><kbd>{$t.rightButton}</kbd> {$t.pan}</span>
  <span><kbd>{$t.wheel}</kbd> Zoom</span>
  <button data-tip={$t.helpTip} on:click={() => modal.set("help")}><kbd>?</kbd> {$t.help}</button>
  {#if $status.state === "error"}
    <span class="stats" role="alert" title={$status.message}>{$status.message}</span>
  {:else if $activeMesh}
    <span class="stats">
      {meshStats($activeMesh).dimensions.map(n => n.toLocaleString($locale, { maximumFractionDigits: 2 })).join(" × ")}
      · {$activeMesh.triangleCount.toLocaleString($locale)} {$t.triangleUnit}
    </span>
  {/if}
  <button class="settings" aria-label={$t.settings} on:click={openSettings}>
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 6h3m4 0h11M3 12h11m4 0h3M3 18h5m4 0h9"/>
      <circle cx="8" cy="6" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="10" cy="18" r="2"/>
    </svg>
  </button>
</footer>
