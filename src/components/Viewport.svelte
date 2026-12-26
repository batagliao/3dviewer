<script lang="ts">
  import { onMount, onDestroy } from "svelte";
  import * as THREE from "three";
  import { createScene } from "../lib/3d/scene";
  import { createControls } from "../lib/3d/controls";
  import { meshDataToGeometry } from "../lib/3d/loader";
  import { beginNativeModel, closeNativeModel, loadNativePlate } from "../lib/3d/nativeLoader";
  import type { MeshData } from "../lib/3d/types";
  import { fitCameraToObject } from "../lib/3d/metrics";
  import { createLatestRequest } from "../lib/3d/latestRequest";
  import {
    selectedPath, meshData, fileSize, renderMode, plateIndex,
    showGrid, showAxes, darkMode, status
  } from "../lib/stores/app";
  import { get } from "svelte/store";

  let canvas: HTMLCanvasElement;
  let handle: ReturnType<typeof createScene> | null = null;
  let controls: { update: () => void; target: THREE.Vector3; dispose: () => void } | null = null;
  let raf = 0;
  let path: string | null = null;
  let overlay = "No file loaded — pick a file from the tree or toolbar.";
  let data: MeshData | null = null;
  const loadRequest = createLatestRequest();
  let activeSession: string | null = null;
  let loadingPlates = false;

  /** Multi-plate project currently loaded, else null. */
  $: plates = data?.plates && data.plates.length > 1 ? data.plates : null;
  $: shownIndex = plates ? Math.min(Math.max($plateIndex, 1), plates.length) : 0;

  function isMultiPlate(d: MeshData | null): d is MeshData & { plates: NonNullable<MeshData["plates"]> } {
    return !!d?.plates && d.plates.length > 1;
  }

  function showPlate(idx: number) {
    if (!handle || !data) return;
    if (isMultiPlate(data)) {
      const clamped = Math.min(Math.max(idx, 1), data.plates.length);
      const p = data.plates[clamped - 1];
      if (p.loaded === false) {
        overlay = p.error ? `Failed to load plate:\n${p.error}` : `Loading plate ${clamped}…`;
        status.set({ state: p.error ? "error" : "loading", message: p.error ?? `Loading plate ${clamped}/${data.plates.length}…` });
        return;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(p.positions.slice(), 3));
      geo.computeVertexNormals();
      handle.setModel(geo);
      if (handle.mesh) fitCameraToObject(handle.camera, controls!, handle.mesh);
      overlay = "";
      const loaded = data.plates.filter((plate) => plate.loaded !== false).length;
      const progress = loadingPlates ? ` — loading plates ${loaded}/${data.plates.length}` : "";
      status.set({ state: "ready", message: `Plate ${clamped}/${data.plates.length} (${p.name}) — ${p.triangleCount.toFixed(0)} tris${progress}` });
    } else {
      handle.setModel(meshDataToGeometry(data));
      if (handle.mesh) fitCameraToObject(handle.camera, controls!, handle.mesh);
    }
  }

  function goPlate(idx: number) {
    if (!plates) return;
    const n = plates.length;
    plateIndex.set(((idx - 1 + n) % n) + 1);
  }
  function prevPlate() { goPlate($plateIndex - 1); }
  function nextPlate() { goPlate($plateIndex + 1); }

  function onKey(e: KeyboardEvent) {
    if (!plates) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
    if (e.key === "PageUp") prevPlate();
    else if (e.key === "PageDown") nextPlate();
  }

  const unsubs = [
    selectedPath.subscribe(async (p) => {
      path = p;
      loadRequest.invalidate();
      if (activeSession) void closeNativeModel(activeSession).catch(() => {});
      activeSession = null;
      loadingPlates = false;
      if (!p || !handle) return;
      await openFile(p);
    }),
    plateIndex.subscribe((i) => showPlate(i)),
    renderMode.subscribe((m) => handle?.setRenderMode(m)),
    showGrid.subscribe((v) => handle?.setHelpers(v, get(showAxes))),
    showAxes.subscribe((v) => handle?.setHelpers(get(showGrid), v)),
    darkMode.subscribe((d) => {
      handle?.setTheme(d);
      document.documentElement.classList.toggle("light", !d);
    })
  ];

  async function openFile(p: string) {
    if (!handle) return;
    const isCurrent = loadRequest.start();
    const sessionId = crypto.randomUUID();
    activeSession = sessionId;
    status.set({ state: "loading", message: `Loading ${p}…` });
    overlay = "Loading…";
    data = null;
    meshData.set(null);
    fileSize.set(0);
    try {
      const result = await beginNativeModel(p, sessionId);
      if (!isCurrent()) {
        void closeNativeModel(sessionId).catch(() => {});
        return;
      }
      const ext = p.split(".").pop() ?? "";
      const loaded = result.mesh;
      if (result.plates.length > 1) {
        loaded.plates = result.plates.map((plate, index) => ({
          ...plate,
          positions: index === 0 ? loaded.positions : new Float32Array(),
          triangleCount: index === 0 ? loaded.triangleCount : 0,
          loaded: index === 0
        }));
        loadingPlates = true;
      }
      data = loaded;
      fileSize.set(result.fileSize);
      meshData.set(loaded);
      if (isMultiPlate(loaded)) {
        // Render directly if the store already holds the first plate.
        if (get(plateIndex) === 1) showPlate(1);
        else plateIndex.set(1);
        void loadRemainingPlates(sessionId, isCurrent);
      } else {
        plateIndex.set(0);
        showPlate(0);
        if (ext.toLowerCase() === "stl" && get(renderMode) === "textured") {
          status.set({ state: "ready", message: `Loaded ${loaded.triangleCount.toFixed(0)} tris (STL has no textures — showing solid)` });
        } else {
          status.set({ state: "ready", message: `Loaded ${loaded.triangleCount.toFixed(0)} tris` });
        }
      }
      if (!isMultiPlate(loaded)) overlay = "";
    } catch (e) {
      void closeNativeModel(sessionId).catch(() => {});
      if (activeSession === sessionId) activeSession = null;
      if (!isCurrent()) return;
      status.set({ state: "error", message: String(e instanceof Error ? e.message : e) });
      overlay = `Failed to load:\n${p}\n${String(e instanceof Error ? e.message : e)}`;
    }
  }

  async function loadRemainingPlates(sessionId: string, isCurrent: () => boolean) {
    // Give the first plate a chance to reach the screen before background work begins.
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    try {
      const count = data?.plates?.length ?? 0;
      for (let index = 1; index < count && isCurrent(); index++) {
        const result = await loadNativePlate(sessionId, index);
        if (!isCurrent() || !data?.plates) return;
        const nextPlates = data.plates.slice();
        nextPlates[index] = {
          ...nextPlates[index],
          positions: result.mesh.positions,
          triangleCount: result.mesh.triangleCount,
          loaded: true
        };
        data = {
          ...data,
          plates: nextPlates,
          triangleCount: data.triangleCount + result.mesh.triangleCount,
          vertexCount: data.vertexCount + result.mesh.vertexCount,
          bboxMin: data.bboxMin.map((v, axis) => Math.min(v, result.mesh.bboxMin[axis])) as [number, number, number],
          bboxMax: data.bboxMax.map((v, axis) => Math.max(v, result.mesh.bboxMax[axis])) as [number, number, number]
        };
        meshData.set(data);
        if (get(plateIndex) === index + 1) showPlate(index + 1);
        else if (get(plateIndex) > 0 && nextPlates[get(plateIndex) - 1]?.loaded !== false) {
          const current = nextPlates[get(plateIndex) - 1];
          status.set({ state: "ready", message: `Plate ${get(plateIndex)}/${count} (${current.name}) — loading plates ${index + 1}/${count}` });
        }
      }
      if (isCurrent()) {
        loadingPlates = false;
        if (data?.plates && get(plateIndex) > 0) {
          const current = data.plates[get(plateIndex) - 1];
          status.set({ state: "ready", message: `Plate ${get(plateIndex)}/${count} (${current.name}) — ${current.triangleCount.toFixed(0)} tris` });
        }
      }
    } catch (e) {
      if (isCurrent() && data?.plates) {
        const message = String(e instanceof Error ? e.message : e);
        data = {
          ...data,
          plates: data.plates.map((plate) => plate.loaded === false ? { ...plate, error: message } : plate)
        };
        meshData.set(data);
        loadingPlates = false;
        if (data.plates?.[get(plateIndex) - 1]?.loaded === false) showPlate(get(plateIndex));
        else status.set({ state: "error", message: `Failed to load remaining plates: ${message}` });
      }
    } finally {
      await closeNativeModel(sessionId).catch(() => {});
      if (activeSession === sessionId) activeSession = null;
    }
  }

  onMount(() => {
    handle = createScene(canvas);
    handle.setTheme(get(darkMode));
    controls = createControls(handle.camera, canvas);
    const loop = () => {
      controls!.update();
      handle!.renderer.render(handle!.scene, handle!.camera);
      raf = requestAnimationFrame(loop);
    };
    loop();
  });

  onDestroy(() => {
    loadRequest.invalidate();
    if (activeSession) void closeNativeModel(activeSession).catch(() => {});
    cancelAnimationFrame(raf);
    unsubs.forEach((u) => u());
    controls?.dispose();
    handle?.dispose();
  });

  export function fit() {
    if (handle?.mesh) fitCameraToObject(handle.camera, controls!, handle.mesh);
  }
</script>

<div class="viewport-wrap">
  <canvas bind:this={canvas}></canvas>
  {#if overlay}
    <div class="overlay"><pre>{overlay}</pre></div>
  {/if}
  {#if plates}
    <div class="plate-pill">Plate {shownIndex} / {plates.length} · {plates[shownIndex - 1].name}</div>
    <button class="plate-nav left" aria-label="Previous plate" on:click={prevPlate}>‹</button>
    <button class="plate-nav right" aria-label="Next plate" on:click={nextPlate}>›</button>
  {/if}
</div>
<svelte:window on:keydown={onKey} />

<style>
  .plate-pill {
    position: absolute; top: 10px; left: 50%; transform: translateX(-50%);
    background: color-mix(in srgb, var(--bg-toolbar) 88%, transparent);
    border: 1px solid var(--border); border-radius: 999px;
    padding: 4px 14px; font-size: 12px; color: var(--fg);
    pointer-events: none; white-space: nowrap;
  }
  .plate-nav {
    position: absolute; top: 50%; transform: translateY(-50%);
    width: 36px; height: 36px; border-radius: 50%;
    display: flex; align-items: center; justify-content: center;
    font-size: 22px; line-height: 1; padding: 0 0 2px 0;
    background: color-mix(in srgb, var(--bg-toolbar) 82%, transparent);
    color: var(--fg); border: 1px solid var(--border);
    opacity: 0.75; cursor: pointer;
  }
  .plate-nav:hover { opacity: 1; border-color: var(--accent); }
  .plate-nav.left { left: 12px; }
  .plate-nav.right { right: 12px; }
</style>
