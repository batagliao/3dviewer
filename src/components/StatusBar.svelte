<script lang="ts">
  import { activeMesh, modal, status } from "../lib/stores/app";
  import { meshStats } from "../lib/3d/metrics";
</script>

<footer>
  <span><kbd>↑</kbd><kbd>↓</kbd> Navegar</span>
  <span><kbd>Arrastar</kbd> Girar</span>
  <span><kbd>Botão direito</kbd> Mover</span>
  <span><kbd>Roda</kbd> Zoom</span>
  <button on:click={() => modal.set("help")}><kbd>?</kbd> Atalhos</button>
  {#if $status.state === "error"}
    <span class="stats" role="alert" title={$status.message}>{$status.message}</span>
  {:else if $activeMesh}
    <span class="stats">
      {meshStats($activeMesh).dimensions.map(n => +n.toFixed(2)).join(" × ")}
      · {$activeMesh.triangleCount.toLocaleString("pt-BR")} triângulos
    </span>
  {/if}
</footer>
