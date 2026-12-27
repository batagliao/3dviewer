<script lang="ts">
  import { activeMesh, meshData, memory, detailsOpen, fileSize } from "../lib/stores/app";
  import { formatBytes, meshStats } from "../lib/3d/metrics";

  const mib = (bytes: number) => (bytes / 1048576).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
  const coords = (values: number[]) => values.map(v => +v.toFixed(2)).join(" × ");
</script>

{#if $activeMesh}
  <article>
    <button class="close" aria-label="Fechar detalhes" on:click={() => detailsOpen.set(false)}>×</button>
    <h2>Detalhes</h2>
    <p>{$activeMesh.sourceFormat.toUpperCase()} · {formatBytes($fileSize)}</p>
    <dl>
      <dt>Dimensões XYZ</dt><dd>{coords(meshStats($activeMesh).dimensions)}</dd>
      <dt>Triângulos</dt><dd>{$activeMesh.triangleCount.toLocaleString("pt-BR")}</dd>
      <dt>Vértices</dt><dd>{$activeMesh.vertexCount.toLocaleString("pt-BR")}</dd>
      <dt>Geometria visível</dt><dd>{formatBytes($memory.geometry)}</dd>
      {#if $meshData?.plates}
        <dt>Cache de placas (inclui a atual)</dt>
        <dd>{mib($memory.cache)} / {mib($memory.budget)} MiB</dd>
        <dt>Triângulos nas placas visitadas</dt><dd>{$meshData.triangleCount.toLocaleString("pt-BR")}</dd>
      {/if}
    </dl>
    <p>Estimativa dos buffers da malha em RAM. Exclui GPU e dados auxiliares.</p>
    <details>
      <summary>Dados técnicos</summary>
      <p>Mín. {coords($activeMesh.bboxMin)}<br/>Máx. {coords($activeMesh.bboxMax)}<br/>UVs: {$activeMesh.hasUvs ? "sim" : "não"}</p>
    </details>
  </article>
{/if}
