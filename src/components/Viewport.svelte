<script lang="ts">
  import { onMount } from "svelte";
  import type { BufferGeometry } from "three";
  import { createScene } from "../lib/3d/scene";
  import { createControls } from "../lib/3d/controls";
  import { PlateGeometryCache } from "../lib/3d/plateGeometry";
  import { beginNativeModel, cancelNativePrefetch, closeNativeModel, loadNativePlate } from "../lib/3d/nativeLoader";
  import type { MeshData } from "../lib/3d/types";
  import { fitCameraToObject } from "../lib/3d/metrics";
  import { createLatestRequest } from "../lib/3d/latestRequest";
  import {
    selectedPath, meshData, fileSize, renderMode, plateIndex,
    showGrid, showAxes, darkMode, status
  } from "../lib/stores/app";
  import { get } from "svelte/store";

  const noModel = "No file loaded — pick a file from the tree or toolbar.";
  let canvas: HTMLCanvasElement;
  let handle: ReturnType<typeof createScene> | null = null;
  let controls: ReturnType<typeof createControls> | null = null;
  let raf = 0;
  let overlay: { kind: "message" | "loading"; text: string } | null = { kind: "message", text: noModel };
  $: loading = overlay?.kind === "loading";
  $: if (controls) controls.enabled = !loading;
  const loadRequest = createLatestRequest();
  const geometryCache = new PlateGeometryCache();
  const emptyPositions = new Float32Array();
  let activeSession: string | null = null;
  const prefetchDelayMs = 750;
  let prefetchTimer: ReturnType<typeof setTimeout> | undefined;

  type PlateStats = Pick<MeshData, "triangleCount" | "vertexCount" | "bboxMin" | "bboxMax">;
  type Prefetch = { id: number; budgetBytes: number; from: number };
  interface Project {
    sessionId: string;
    plates: { id: string; name: string }[];
    stats: Map<number, PlateStats>;
    pending?: { index: number; prefetch?: Prefetch };
    direction: -1 | 1;
    prefetchId: number;
    attemptedFrom?: number;
  }
  let project: Project | null = null;
  $: plates = project?.plates;
  $: shownIndex = plates ? Math.min(Math.max($plateIndex, 1), plates.length) : 0;

  function invalidate() {
    clearTimeout(prefetchTimer);
    if (!raf && handle) raf = requestAnimationFrame(draw);
  }

  function draw() {
    // update() can emit change; coalesce it with the frame already in progress.
    const moving = controls?.update();
    handle?.renderer.render(handle.scene, handle.camera);
    raf = 0;
    if (moving) invalidate();
    else schedulePrefetch();
  }

  function showGeometry(index: number, geometry: BufferGeometry) {
    if (!handle) return;
    if (handle.mesh?.geometry !== geometry) {
      handle.setModel(geometry);
      fit();
    }
    geometryCache.trim(index);
    overlay = null;
  }

  function publishPlate(current: Project, index: number, mesh: MeshData) {
    const { triangleCount, vertexCount, bboxMin, bboxMax } = mesh;
    current.stats.set(index, { triangleCount, vertexCount, bboxMin, bboxMax });
    const aggregate: PlateStats = { triangleCount: 0, vertexCount: 0, bboxMin: [...bboxMin], bboxMax: [...bboxMax] };
    for (const stats of current.stats.values()) {
      aggregate.triangleCount += stats.triangleCount;
      aggregate.vertexCount += stats.vertexCount;
      for (let axis = 0; axis < 3; axis++) {
        aggregate.bboxMin[axis] = Math.min(aggregate.bboxMin[axis], stats.bboxMin[axis]);
        aggregate.bboxMax[axis] = Math.max(aggregate.bboxMax[axis], stats.bboxMax[axis]);
      }
    }
    meshData.set({
      ...mesh,
      ...aggregate,
      plates: current.plates.map((plate, i) => {
        const cached = geometryCache.peek(i);
        return {
          ...plate,
          positions: cached?.positions ?? emptyPositions,
          triangleCount: current.stats.get(i)?.triangleCount ?? 0,
          loaded: !!cached,
        };
      }),
    });
    status.set({
      state: "ready",
      message: `Plate ${index + 1}/${current.plates.length} (${current.plates[index].name}) — ${triangleCount} tris`,
    });
  }

  async function showPlate(selected: number) {
    const current = project;
    if (!current || selected < 1 || selected > current.plates.length) return;
    clearTimeout(prefetchTimer);
    const index = selected - 1;
    if (current.attemptedFrom !== index) current.attemptedFrom = undefined;
    const pending = current.pending;
    if (pending?.prefetch && pending.index !== index) {
      void cancelNativePrefetch(current.sessionId, pending.prefetch.id).catch(() => {});
    }
    geometryCache.discardPrefetchExcept(index);
    const cached = geometryCache.get(index);
    if (cached) {
      showGeometry(index, cached.geometry);
      publishPlate(current, index, cached.mesh);
      schedulePrefetch();
      return;
    }
    overlay = { kind: "loading", text: `Loading plate ${selected} of ${current.plates.length}…` };
    status.set({ state: "loading", message: `Loading plate ${selected}/${current.plates.length}…` });
    if (!pending) await requestPlate(current, index);
  }

  function schedulePrefetch() {
    clearTimeout(prefetchTimer);
    const current = project;
    const from = get(plateIndex) - 1;
    if (!current || current.pending || raf || document.hidden || from < 0 ||
        current.attemptedFrom === from || !geometryCache.peek(from)) return;
    const index = (from + current.direction + current.plates.length) % current.plates.length;
    if (geometryCache.peek(index) || geometryCache.remainingBytes < 8192) return;
    prefetchTimer = setTimeout(() => {
      if (project !== current || document.hidden || get(plateIndex) !== from + 1 || current.pending) return;
      current.attemptedFrom = from;
      const prefetch = { id: ++current.prefetchId, budgetBytes: geometryCache.remainingBytes, from };
      void requestPlate(current, index, prefetch);
    }, prefetchDelayMs);
  }

  async function requestPlate(current: Project, index: number, prefetch?: Prefetch) {
    current.pending = { index, prefetch };
    let retrySelected = false;
    try {
      const { mesh } = await loadNativePlate(current.sessionId, index, prefetch);
      if (project !== current) return;
      const selected = get(plateIndex) - 1;
      if (selected === index) {
        const { geometry } = geometryCache.add(index, mesh);
        showGeometry(index, geometry);
        publishPlate(current, index, mesh);
      } else if (prefetch?.from === selected && !raf && !document.hidden) {
        geometryCache.prefetch(index, mesh);
      }
    } catch (error) {
      if (project !== current || get(plateIndex) !== index + 1) return;
      if (prefetch) retrySelected = true;
      else {
        const message = error instanceof Error ? error.message : String(error);
        overlay = { kind: "message", text: `Failed to load plate ${index + 1}:\n${message}` };
        status.set({ state: "error", message });
      }
    } finally {
      current.pending = undefined;
      if (project === current) {
        const latest = get(plateIndex);
        if (retrySelected || (latest !== index + 1 && !geometryCache.peek(latest - 1))) {
          void showPlate(latest);
        } else {
          schedulePrefetch();
        }
      }
    }
  }

  function goPlate(direction: -1 | 1) {
    if (loading || !project) return;
    const n = project.plates.length;
    project.direction = direction;
    plateIndex.set(((get(plateIndex) - 1 + direction + n) % n) + 1);
  }
  function prevPlate() { goPlate(-1); }
  function nextPlate() { goPlate(1); }

  function onKey(e: KeyboardEvent) {
    if (!plates) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
    if (e.key === "PageUp") prevPlate();
    else if (e.key === "PageDown") nextPlate();
  }

  function clearModel() {
    clearTimeout(prefetchTimer);
    loadRequest.invalidate();
    if (activeSession) void closeNativeModel(activeSession).catch(() => {});
    activeSession = null;
    project = null;
    handle?.setModel(null);
    geometryCache.clear();
    meshData.set(null);
    fileSize.set(0);
    plateIndex.set(0);
  }

  async function openFile(path: string) {
    const isCurrent = loadRequest.start();
    const sessionId = crypto.randomUUID();
    activeSession = sessionId;
    status.set({ state: "loading", message: `Loading ${path}…` });
    overlay = { kind: "loading", text: "Loading model…" };
    try {
      const result = await beginNativeModel(path, sessionId);
      if (!isCurrent()) {
        void closeNativeModel(sessionId).catch(() => {});
        return;
      }
      const mesh = result.mesh;
      const { geometry } = geometryCache.add(0, mesh);
      fileSize.set(result.fileSize);
      if (result.plates.length > 1) {
        project = { sessionId, plates: result.plates, stats: new Map(), direction: 1, prefetchId: 0 };
        plateIndex.set(1);
      } else {
        activeSession = null;
        showGeometry(0, geometry);
        meshData.set(mesh);
        const note = mesh.sourceFormat === "stl" && get(renderMode) === "textured"
          ? " (STL has no textures — showing solid)"
          : "";
        status.set({ state: "ready", message: `Loaded ${mesh.triangleCount} tris${note}` });
      }
    } catch (error) {
      if (!isCurrent()) {
        void closeNativeModel(sessionId).catch(() => {});
        return;
      }
      clearModel();
      const message = error instanceof Error ? error.message : String(error);
      status.set({ state: "error", message });
      overlay = { kind: "message", text: `Failed to load:\n${path}\n${message}` };
    }
  }

  onMount(() => {
    const scene = createScene(canvas, invalidate);
    const orbit = createControls(scene.camera, canvas);
    handle = scene;
    controls = orbit;
    orbit.addEventListener("change", invalidate);
    canvas.addEventListener("webglcontextrestored", invalidate);
    document.addEventListener("visibilitychange", schedulePrefetch);
    const unsubs = [
      plateIndex.subscribe(showPlate),
      selectedPath.subscribe((path) => {
        clearModel();
        if (path) void openFile(path);
        else {
          overlay = { kind: "message", text: noModel };
          status.set({ state: "empty", message: "No file loaded" });
        }
      }),
      renderMode.subscribe((mode) => scene.setRenderMode(mode)),
      showGrid.subscribe((visible) => scene.setHelpers(visible, get(showAxes))),
      showAxes.subscribe((visible) => scene.setHelpers(get(showGrid), visible)),
      darkMode.subscribe((dark) => {
        scene.setTheme(dark);
        document.documentElement.classList.toggle("light", !dark);
      }),
    ];
    return () => {
      unsubs.forEach((unsubscribe) => unsubscribe());
      clearModel();
      cancelAnimationFrame(raf);
      canvas.removeEventListener("webglcontextrestored", invalidate);
      document.removeEventListener("visibilitychange", schedulePrefetch);
      orbit.dispose();
      scene.dispose();
      handle = null;
      controls = null;
    };
  });

  export function fit() {
    if (handle?.mesh && controls) {
      fitCameraToObject(handle.camera, controls, handle.mesh);
      invalidate();
    }
  }
</script>

<div class="viewport-wrap">
  <canvas bind:this={canvas}></canvas>
  <div class:overlay={loading} class:loading-overlay={loading} role="status">
    {#if overlay?.kind === "loading"}
      <div class="loading-card">
        <span class="loading-spinner" aria-hidden="true"></span>
        <span>{overlay.text}</span>
      </div>
    {/if}
  </div>
  {#if overlay?.kind === "message"}
    <div class="overlay"><pre>{overlay.text}</pre></div>
  {/if}
  {#if plates}
    <div class="plate-switcher" role="group" aria-label="Plate navigation">
      <button class="plate-nav" aria-label="Previous plate" disabled={loading} on:click={prevPlate}>
        <span class="plate-arrow" aria-hidden="true">‹</span> Prev
      </button>
      <div class="plate-details">
        <span class="plate-count">Plate {shownIndex} of {plates.length}</span>
        <span class="plate-name" title={plates[shownIndex - 1].name}>{plates[shownIndex - 1].name}</span>
      </div>
      <button class="plate-nav" aria-label="Next plate" disabled={loading} on:click={nextPlate}>
        Next <span class="plate-arrow" aria-hidden="true">›</span>
      </button>
    </div>
  {/if}
</div>
<svelte:window on:keydown={onKey} />

<style>
  .loading-overlay {
    background: color-mix(in srgb, var(--bg) 65%, transparent);
    pointer-events: auto;
    cursor: wait;
  }
  .loading-card {
    display: grid;
    justify-items: center;
    gap: 14px;
    width: min(100%, 240px);
    padding: 24px 16px;
    background: var(--bg-panel);
    border: 1px solid var(--border);
    border-radius: 12px;
    box-shadow: 0 8px 24px rgb(0 0 0 / 25%);
    color: var(--fg);
    font-size: 15px;
    font-weight: 600;
  }
  .loading-spinner {
    width: 34px;
    height: 34px;
    border: 3px solid var(--border);
    border-top-color: var(--accent);
    border-right-color: var(--accent);
    border-radius: 50%;
    animation: spin 0.8s linear infinite;
  }
  @keyframes spin {
    to { transform: rotate(1turn); }
  }
  @media (prefers-reduced-motion: reduce) {
    .loading-spinner { animation: none; }
  }
  .plate-switcher {
    position: absolute;
    top: 12px;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 8px;
    width: max-content;
    max-width: calc(100% - 24px);
    padding: 6px;
    background: var(--bg-panel);
    border: 1px solid var(--border);
    border-radius: 10px;
    box-shadow: 0 4px 16px rgb(0 0 0 / 25%);
  }
  .plate-details {
    display: grid;
    justify-items: center;
    min-width: 0;
    width: 180px;
    text-align: center;
  }
  .plate-count {
    font-weight: 600;
  }
  .plate-name {
    width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--fg-dim);
    font-size: 12px;
  }
  .plate-nav {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: center;
    gap: 5px;
    min-width: 64px;
    min-height: 40px;
    background: var(--bg-toolbar);
    border-color: var(--accent);
    font-weight: 600;
  }
  .plate-arrow {
    font-size: 20px;
    line-height: 1;
  }
  .plate-nav:hover:not(:disabled) {
    background: color-mix(in srgb, var(--bg-toolbar) 80%, var(--accent));
  }
  .plate-nav:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .plate-nav:disabled { opacity: 0.45; cursor: wait; }
</style>
