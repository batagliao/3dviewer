<script lang="ts">
  import { activeMesh, modal, status } from "../lib/stores/app";
  import { meshStats } from "../lib/3d/metrics";

  function openSettings(event: MouseEvent & { currentTarget: HTMLButtonElement }) {
    // Only restore focus to the trigger after keyboard activation.
    if (event.detail > 0) event.currentTarget.blur();
    modal.set("settings");
  }
</script>

<footer>
  <span><kbd>↑</kbd><kbd>↓</kbd> Navegar</span>
  <span><kbd>Arrastar</kbd> Girar</span>
  <span><kbd>Botão direito</kbd> Mover</span>
  <span><kbd>Roda</kbd> Zoom</span>
  <button data-tip="Atalhos de teclado (?)" on:click={() => modal.set("help")}><kbd>?</kbd> Atalhos</button>
  {#if $status.state === "error"}
    <span class="stats" role="alert" title={$status.message}>{$status.message}</span>
  {:else if $activeMesh}
    <span class="stats">
      {meshStats($activeMesh).dimensions.map(n => +n.toFixed(2)).join(" × ")}
      · {$activeMesh.triangleCount.toLocaleString("pt-BR")} triângulos
    </span>
  {/if}
  <button class="settings" aria-label="Preferências" on:click={openSettings}>
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 6h3m4 0h11M3 12h11m4 0h3M3 18h5m4 0h9"/>
      <circle cx="8" cy="6" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="10" cy="18" r="2"/>
    </svg>
  </button>
</footer>
