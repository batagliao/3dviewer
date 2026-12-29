<script lang="ts">
  import { t } from "../lib/i18n";
  import { materialColor } from "../lib/ui/preferences";

  const swatches = ["#f69b49", "#e45353", "#ac76e8", "#408de8", "#20b9bd",
    "#53b872", "#f3d257", "#ffffff", "#929ca8", "#24272c"];
  let root: HTMLDivElement;
  let trigger: HTMLButtonElement;
  let open = false;

  function dismiss(event: Event) {
    if (!root.contains(event.target as Node)) open = false;
  }

  function escape(event: KeyboardEvent) {
    if (open && event.key === "Escape") {
      event.preventDefault();
      open = false;
      trigger.focus();
    }
  }
</script>

<svelte:window on:pointerdown={dismiss} on:focusin={dismiss} on:keydown={escape} />

<div class="picker" bind:this={root}>
  <button bind:this={trigger} aria-label={$t.materialColor} data-tip={$t.materialColor}
    aria-expanded={open} class:active={open} on:click={() => open = !open}>
    <span style:background={$materialColor ?? "conic-gradient(#e45353,#f3d257,#53b872,#408de8,#ac76e8,#e45353)"}></span>
  </button>
  {#if open}
    <div class="palette" role="group" aria-label={$t.materialColor}>
      <strong>{$t.materialColor}</strong>
      <div class="swatches">
        {#each swatches as color}
          <button aria-label={color} aria-pressed={$materialColor === color}
            on:click={() => materialColor.set(color)}>
            <span style:background={color}></span>
          </button>
        {/each}
      </div>
      <label>{$t.customColor}
        <input type="color" value={$materialColor ?? swatches[0]}
          on:input={event => materialColor.set(event.currentTarget.value)} />
      </label>
      <button class="reset" on:click={() => materialColor.set(null)}>{$t.resetColor}</button>
    </div>
  {/if}
</div>

<style>
  .picker { position:relative }
  span { width:18px; height:18px; border-radius:50%; border:1px solid #8888 }
  .palette { background:var(--panel); border:1px solid var(--border); border-radius:10px; box-shadow:0 6px 18px #080c122e;
    position:absolute; bottom:calc(100% + 14px); left:50%; transform:translateX(-50%); padding:12px; width:204px; font-size:13px }
  .swatches { display:grid; grid-template-columns:repeat(5,1fr); margin:8px 0 }
  .picker .swatches button[aria-label] { padding:5px }
  .swatches span { width:24px; height:24px }
  [aria-pressed="true"] span { outline:2px solid var(--accent); outline-offset:2px }
  label { display:flex; align-items:center; justify-content:space-between }
  input { width:40px; height:30px; cursor:pointer }
  .reset { margin-top:8px; width:100%; background:var(--field); color:var(--accent) }
</style>
