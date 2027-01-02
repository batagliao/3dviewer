<script lang="ts">
  import { t, language } from "../lib/i18n";
  import { modal, startup, theme, rotationStep, keepAngle, defaultGrid, defaultAxes, placement } from "../lib/stores/app";
  import { steps } from "../lib/ui/preferences";

  import { open, ask, message } from "@tauri-apps/plugin-dialog";
  import { onMount } from "svelte";
  import { getVersion } from "@tauri-apps/api/app";
  import { invoke, isTauri } from "@tauri-apps/api/core";
  import FolderIcon from "./FolderIcon.svelte";

  let pickerError = false;
  let version = "";
  let supported = false;
  let automatic = true;
  let activity: "" | "checking" | "installing" = "";

  onMount(() => {
    if (!isTauri()) return;
    automatic = localStorage.getItem("automaticUpdates") !== "false";
    void Promise.all([getVersion(), invoke<boolean>("supports_update")]).then(([current, available]) => {
      version = import.meta.env.DEV ? `${current}-dev` : current;
      supported = available;
      if (supported && automatic && import.meta.env.PROD) void checkUpdate(false);
    }).catch(console.error);
  });

  async function checkUpdate(manual: boolean) {
    if (activity) return;
    activity = "checking";
    let installing = false;
    try {
      const next = await invoke<string | null>("check_update", { install: null });
      if (!next) {
        if (manual) await message($t.latest);
        return;
      }
      installing = await ask($t.updatePrompt.replace("{version}", next), {
        title: $t.update, okLabel: $t.now, cancelLabel: $t.later
      });
      if (installing) {
        activity = "installing";
        await invoke("check_update", { install: next });
        await message($t.retry);
      }
    } catch (error) {
      console.error(error);
      if (manual || installing) await message(installing
        ? $t.installError
        : $t.checkError);
    } finally {
      activity = "";
    }
  }
  async function chooseFolder() {
    pickerError = false;
    try {
      const folder = await open({ directory: true, title: $t.chooseFolder });
      if (typeof folder === "string") $startup = { mode: "fixed", folder };
    } catch {
      pickerError = true;
    }
  }

  function changeMode(select: HTMLSelectElement) {
    pickerError = false;
    if (select.value === "fixed" && !$startup.folder) {
      select.value = $startup.mode;
      void chooseFolder();
    } else {
      $startup.mode = select.value as typeof $startup.mode;
    }
  }

  let dialog: HTMLDialogElement;
  $: shortcuts = [
    [$t.tree, "↑ ↓ / W S"], [$t.expand, "← → / A D"],
    [$t.switchPlate, "Page Up / Page Down"], [$t.filter, "/"],
    [$t.fit, "F"], [$t.home, "Home"], [$t.grid, "G"],
    [$t.orthographic + " / " + $t.perspective, "P"],
    [$t.details, "I"], [$t.rotate, $t.drag], [$t.pan, $t.rightDrag],
    ["Zoom", $t.wheel], [$t.cancel, "Esc"], [$t.clearFilter, "Esc"], [$t.showHelp, "?"]
  ];
  $: if (dialog && $modal && !dialog.open) dialog.showModal();
</script>

<dialog class:preferences={$modal === "settings"} bind:this={dialog} aria-labelledby="dialog-title" on:close={() => modal.set(null)}>
  <button class="close" aria-label={$t.close} on:click={() => dialog.close()}>×</button>
  <h2 id="dialog-title">{$modal === "settings" ? $t.settings : $t.help}</h2>
  {#if $modal === "settings"}
    <div class="columns">
      <div>
        <h3><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M7 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0M13 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0M7 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0"/></svg>{$t.general}</h3>
        <label>{$t.language}
          <select bind:value={$language}>
            <option value="en-US">English (US)</option>
            <option value="pt-BR">Português (Brasil)</option>
            <option value="system">{$t.systemLanguage}</option>
          </select>
        </label>
        <div class="theme-row">
          <span id="theme-label">{$t.theme}</span>
          <div class="themes" role="radiogroup" aria-labelledby="theme-label">
            {#each ["light", "dark", "system"] as mode}
              <label>
                <input type="radio" name="theme" value={mode} bind:group={$theme} />
                {$t[mode as "light" | "dark" | "system"]}
              </label>
            {/each}
          </div>
        </div>
        <label>{$t.onStart}
          <select value={$startup.mode} on:change={event => changeMode(event.currentTarget)}>
            <option value="last">{$t.last}</option>
            <option value="fixed">{$t.fixed}</option>
            <option value="none">{$t.none}</option>
          </select>
        </label>
        {#if $startup.mode === "fixed"}
          <button class="folder-picker" title={$startup.folder} on:click={chooseFolder}>
            <FolderIcon size={17} /><span>{$startup.folder}</span> {$t.change}
          </button>
        {/if}
        {#if pickerError}<p role="alert">{$t.pickerError}</p>{/if}

        <h3><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 3 7v10l9 5 9-5V7L12 2ZM3 7l9 5 9-5M12 12v10"/></svg>{$t.viewport}</h3>
        <label>{$t.step}
          <select bind:value={$rotationStep}>
            {#each steps as step}<option value={step}>{step}°</option>{/each}
          </select>
        </label>
        <label>{$t.showGrid}<input class="switch" type="checkbox" bind:checked={$defaultGrid} /></label>
        <label>{$t.showAxes}<input class="switch" type="checkbox" bind:checked={$defaultAxes} /></label>
        <label>
          <span>{$t.keep} <small>{$t.whenSwitching}</small></span>
          <input class="switch" type="checkbox" bind:checked={$keepAngle} />
        </label>
      </div>
      <div>
        <h3><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11a9 9 0 1 1 4 8M3 5v6h6M8 13l4-3 4 3v4l-4 2-4-2z"/></svg>{$t.placement}</h3>
        <label>{$t.autoOpen}<input class="switch" type="checkbox" bind:checked={$placement.automatic} /></label>
        <div class="formats">
          {#each ["stl", "obj", "3mf", "step"] as ext}
            <label><input type="checkbox" disabled={!$placement.automatic}
              bind:checked={$placement[ext as "stl" | "obj" | "3mf" | "step"]} />{ext.toUpperCase()}</label>
          {/each}
        </div>
        <label>{$t.bed}<input class="switch" type="checkbox" bind:checked={$placement.bed} /></label>
        {#if version}
          <h3><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10a9 9 0 0 1 15-5l3 3m0-6v6h-6M21 14a9 9 0 0 1-15 5l-3-3m0 6v-6h6"/></svg>{$t.updates}</h3>
          <div class="version">LightQube {version}</div>
          {#if supported}
            <label>{$t.autoUpdate}
              <input class="switch" type="checkbox" bind:checked={automatic}
                on:change={(event) => localStorage.setItem("automaticUpdates", String(event.currentTarget.checked))} />
            </label>
            <button class="update" disabled={!!activity} on:click={() => checkUpdate(true)}>{activity ? $t[activity] : $t.check}</button>
          {:else}
            <p>{$t.packageUpdate}</p>
          {/if}
        {/if}
      </div>
    </div>
  {:else}
    {#each shortcuts as [label, key]}<section>{label}<kbd>{key}</kbd></section>{/each}
  {/if}
</dialog>

<style>
  .folder-picker { display:flex; align-items:center; gap:8px; width:100%; background:var(--surface); padding:8px }
  .folder-picker span { flex:1; text-align:left; white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
  .preferences { width:min(860px,95vw); padding:22px 26px 26px }
  .preferences h2 { font-size:22px; border-bottom:1px solid var(--border); padding-bottom:18px; margin-bottom:20px }
  .preferences .close { color:var(--dim); font-size:24px }
  .columns { display:grid; grid-template-columns:1fr 1fr; gap:0 }
  .columns > div { min-width:0 }
  .columns > div:first-child { padding-right:24px }
  .columns > div + div { border-left:1px solid var(--border); padding-left:24px }
  h3 {
    display:flex; align-items:center; gap:10px; margin:26px 0 12px; color:var(--fg);
    font-size:17px; letter-spacing:normal; text-transform:none; white-space:normal;
  }
  h3:first-child { margin-top:0 }
  h3 svg { color:var(--accent); width:21px; height:21px }
  small { display:block; margin-top:3px; font-size:13px; color:var(--dim) }
  select { max-width:65% }
  .theme-row,.formats,.version {
    display:flex; align-items:center; justify-content:space-between; gap:8px;
    padding:11px 0; border-top:1px solid var(--border);
  }
  .theme-row { flex-wrap:wrap }
  .themes,.formats label { display:flex; background:var(--surface); border:1px solid var(--border); border-radius:7px }
  .themes label { position:relative; border:0; border-radius:5px; padding:7px 12px; cursor:pointer }
  .themes input { position:absolute; inset:0; width:100%; height:100%; opacity:0; cursor:pointer }
  .themes label:hover,.formats label:hover { background:var(--hover) }
  .themes label:has(:checked) { background:var(--accent); color:var(--field); font-weight:600 }
  .themes label:has(:focus-visible) { outline:2px solid var(--fg); outline-offset:2px }
  .formats label { flex:1; justify-content:center; gap:6px; cursor:pointer }
  .formats label:has(:disabled) { opacity:.5; cursor:default }
  input { margin:0 }
  input.switch {
    appearance:none; flex:none; width:36px; height:20px; padding:3px;
    background:var(--dim); border-radius:12px; cursor:pointer; outline-offset:3px;
  }
  input.switch::before {
    content:""; display:block; width:14px; height:14px; border-radius:50%; background:var(--field);
  }
  input.switch:checked { background:var(--accent) }
  input.switch:checked::before { transform:translateX(16px) }
  .version { color:var(--dim); font-size:12px; font-weight:600; letter-spacing:1px }
  .update { margin-top:14px; border:1px solid var(--accent); padding-inline:16px }
  @media (prefers-reduced-motion:no-preference) {
    input,input::before,.themes label { transition:background-color .15s, transform .15s }
  }
  @media (max-width:780px) {
    .preferences { width:min(460px,95vw); padding:18px }
    .columns { grid-template-columns:1fr; gap:24px }
    .columns > div:first-child { padding:0 }
    .columns > div + div { border:0; padding:0 }
  }
</style>
