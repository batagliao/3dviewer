<script lang="ts">
  import { modal, theme, rotationStep, keepAngle, showGrid, showAxes, placement } from "../lib/stores/app";
  import { steps } from "../lib/ui/preferences";

  let dialog: HTMLDialogElement;
  const shortcuts = [
    ["Navegar na árvore", "↑ ↓ / W S"], ["Fechar ou abrir pasta", "← → / A D"],
    ["Trocar de placa", "Page Up / Page Down"], ["Filtrar modelos", "/"],
    ["Enquadrar", "F"], ["Vista inicial", "Home"], ["Grade", "G"],
    ["Detalhes", "I"], ["Girar", "Arrastar"], ["Mover", "Arrastar com botão direito"],
    ["Zoom", "Roda"], ["Cancelar seleção ou cálculo", "Esc"], ["Fechar ou limpar filtro", "Esc"], ["Mostrar atalhos", "?"]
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
    <h3>Orientação e posicionamento</h3>
    <label>Orientar automaticamente ao abrir<input type="checkbox" bind:checked={$placement.automatic} /></label>
    <div class="formats">
      {#each ["stl", "obj", "3mf"] as ext}
        <label>{ext.toUpperCase()}<input type="checkbox" disabled={!$placement.automatic}
          bind:checked={$placement[ext as "stl" | "obj" | "3mf"]} /></label>
      {/each}
    </div>
    <label>Apoiar modelo no plano<input type="checkbox" bind:checked={$placement.bed} /></label>
  {:else}
    {#each shortcuts as [label, key]}<section>{label}<kbd>{key}</kbd></section>{/each}
  {/if}
</dialog>

<style>
  .formats { display:flex; justify-content:space-between }
  .formats label { border:0 }
</style>
