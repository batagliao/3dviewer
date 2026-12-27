<script lang="ts">
  import { modal, theme, rotationStep, keepAngle, showGrid, showAxes } from "../lib/stores/app";
  import { steps } from "../lib/ui/preferences";

  let dialog: HTMLDialogElement;
  const shortcuts = [
    ["Navegar na árvore", "↑ ↓ / W S"], ["Fechar ou abrir pasta", "← → / A D"],
    ["Trocar de placa", "Page Up / Page Down"], ["Filtrar modelos", "/"],
    ["Enquadrar", "F"], ["Vista inicial", "Home"], ["Grade", "G"],
    ["Detalhes", "I"], ["Girar", "Arrastar"], ["Mover", "Arrastar com botão direito"],
    ["Zoom", "Roda"], ["Fechar ou limpar filtro", "Esc"], ["Mostrar atalhos", "?"]
  ];
  $: if (dialog && $modal && !dialog.open) dialog.showModal();
</script>

<dialog bind:this={dialog} aria-labelledby="dialog-title" on:close={() => modal.set(null)}>
  <button class="close" aria-label="Fechar" on:click={() => dialog.close()}>×</button>
  <h2 id="dialog-title">{$modal === "settings" ? "Preferências" : "Atalhos"}</h2>
  {#if $modal === "settings"}
    <label>Tema
      <select bind:value={$theme}>
        <option value="dark">Escuro</option><option value="light">Claro</option>
        <option value="system">Sistema</option>
      </select>
    </label>
    <label>Passo de rotação
      <select bind:value={$rotationStep}>
        {#each steps as step}<option value={step}>{step}°</option>{/each}
      </select>
    </label>
    <label>Mostrar grade<input type="checkbox" bind:checked={$showGrid} /></label>
    <label>Mostrar eixos<input type="checkbox" bind:checked={$showAxes} /></label>
    <label>Manter ângulo ao trocar de modelo<input type="checkbox" bind:checked={$keepAngle} /></label>
  {:else}
    {#each shortcuts as [label, key]}<section>{label}<kbd>{key}</kbd></section>{/each}
  {/if}
</dialog>
