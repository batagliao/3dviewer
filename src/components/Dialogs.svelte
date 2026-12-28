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
      version = current;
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
    [$t.details, "I"], [$t.rotate, $t.drag], [$t.pan, $t.rightDrag],
    ["Zoom", $t.wheel], [$t.cancel, "Esc"], [$t.clearFilter, "Esc"], [$t.showHelp, "?"]
  ];
  $: if (dialog && $modal && !dialog.open) dialog.showModal();
</script>

<dialog bind:this={dialog} aria-labelledby="dialog-title" on:close={() => modal.set(null)}>
  <button class="close" aria-label={$t.close} on:click={() => dialog.close()}>×</button>
  <h2 id="dialog-title">{$modal === "settings" ? $t.settings : $t.help}</h2>
  {#if $modal === "settings"}
    <label>{$t.language}
      <select bind:value={$language}>
        <option value="en-US">English (US)</option>
        <option value="pt-BR">Português (Brasil)</option>
        <option value="system">{$t.systemLanguage}</option>
      </select>
    </label>
    <label>{$t.theme}
      <select bind:value={$theme}>
        <option value="dark">{$t.dark}</option><option value="light">{$t.light}</option>
        <option value="system">{$t.system}</option>
      </select>
    </label>
    <label>{$t.step}
      <select bind:value={$rotationStep}>
        {#each steps as step}<option value={step}>{step}°</option>{/each}
      </select>
    </label>
    <label>{$t.showGrid}<input type="checkbox" bind:checked={$defaultGrid} /></label>
    <label>{$t.showAxes}<input type="checkbox" bind:checked={$defaultAxes} /></label>
    <label>{$t.keep}<input type="checkbox" bind:checked={$keepAngle} /></label>
    <h3>{$t.startup}</h3>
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
    <h3>{$t.placement}</h3>
    <label>{$t.autoOpen}<input type="checkbox" bind:checked={$placement.automatic} /></label>
    <div class="formats">
      {#each ["stl", "obj", "3mf"] as ext}
        <label>{ext.toUpperCase()}<input type="checkbox" disabled={!$placement.automatic}
          bind:checked={$placement[ext as "stl" | "obj" | "3mf"]} /></label>
      {/each}
    </div>
    <label>{$t.bed}<input type="checkbox" bind:checked={$placement.bed} /></label>
    {#if version}
      <h3>MeshPeek {version}</h3>
      {#if supported}
        <label>{$t.autoUpdate}
          <input type="checkbox" bind:checked={automatic}
            on:change={(event) => localStorage.setItem("automaticUpdates", String(event.currentTarget.checked))} />
        </label>
        <button disabled={!!activity} on:click={() => checkUpdate(true)}>{activity ? $t[activity] : $t.check}</button>
      {:else}
        <p>{$t.packageUpdate}</p>
      {/if}
    {/if}
  {:else}
    {#each shortcuts as [label, key]}<section>{label}<kbd>{key}</kbd></section>{/each}
  {/if}
</dialog>

<style>
  .folder-picker { display:flex; align-items:center; gap:8px; width:100%; background:var(--surface); padding:8px }
  .folder-picker span { flex:1; text-align:left; white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
  .formats { display:flex; justify-content:space-between }
  .formats label { border:0 }
</style>
