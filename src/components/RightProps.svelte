<script lang="ts">
  import { t, locale } from "../lib/i18n";
  import { activeMesh, meshData, memory, detailsOpen, fileSize } from "../lib/stores/app";
  import { formatBytes, meshStats } from "../lib/3d/metrics";

  $: mib = (bytes: number) => (bytes / 1048576).toLocaleString($locale, { maximumFractionDigits: 2 });
  $: coords = (values: number[]) => values.map(v => v.toLocaleString($locale, { maximumFractionDigits: 2 })).join(" × ");
</script>

{#if $activeMesh}
  <article>
    <button class="close" aria-label={$t.closeDetails} on:click={() => detailsOpen.set(false)}>×</button>
    <h2>{$t.details}</h2>
    <p>{$activeMesh.sourceFormat.toUpperCase()} · {formatBytes($fileSize, $locale)}</p>
    <dl>
      <dt>{$t.dimensions}</dt><dd>{coords(meshStats($activeMesh).dimensions)}</dd>
      <dt>{$t.triangles}</dt><dd>{$activeMesh.triangleCount.toLocaleString($locale)}</dd>
      <dt>{$t.vertices}</dt><dd>{$activeMesh.vertexCount.toLocaleString($locale)}</dd>
      <dt>{$t.geometry}</dt><dd>{formatBytes($memory.geometry, $locale)}</dd>
      {#if $meshData?.plates}
        <dt>{$t.cache}</dt>
        <dd>{mib($memory.cache)} / {mib($memory.budget)} MiB</dd>
        <dt>{$t.visited}</dt><dd>{$meshData.triangleCount.toLocaleString($locale)}</dd>
      {/if}
    </dl>
    <p>{$t.estimate}</p>
    <details>
      <summary>{$t.technical}</summary>
      <p>{$t.min} {coords($activeMesh.bboxMin)}<br/>{$t.max} {coords($activeMesh.bboxMax)}<br/>UVs: {$activeMesh.hasUvs ? $t.yes : $t.no}</p>
    </details>
  </article>
{/if}
