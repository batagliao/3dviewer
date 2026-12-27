<script lang="ts">
  import { onMount } from "svelte";
  import { Vector3, type BufferGeometry } from "three";
  import ViewCube from "./ViewCube.svelte";
  import RightProps from "./RightProps.svelte";
  import FileIcon from "./FileIcon.svelte";
  import { basename, canUseShortcut } from "../lib/ui/preferences";
  import { createScene } from "../lib/3d/scene";
  import { createControls } from "../lib/3d/controls";
  import { PlateGeometryCache } from "../lib/3d/plateGeometry";
  import { beginNativeModel, cancelNativePrefetch, closeNativeModel, loadNativePlate } from "../lib/3d/nativeLoader";
  import type { MeshData } from "../lib/3d/types";
  import { fitCameraToObject } from "../lib/3d/metrics";
  import { createLatestRequest } from "../lib/3d/latestRequest";
  import {
    selectedPath, meshData, fileSize, renderMode, plateIndex,
    showGrid, showAxes, darkMode, status, activeMesh, memory, keepAngle, rotationStep, detailsOpen
  } from "../lib/stores/app";
  import { get } from "svelte/store";

  const noModel = "Escolha um modelo na árvore ou abra um arquivo STL, OBJ ou 3MF.";
  let cube: ViewCube;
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
  let displayed = 0;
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
    if (handle) cube?.sync(handle.camera);
    raf = 0;
    if (moving) invalidate();
    else schedulePrefetch();
  }

  function showGeometry(index: number, geometry: BufferGeometry) {
    if (!handle) return;
    if (handle.mesh?.geometry !== geometry) {
      handle.setModel(geometry);
      if (get(keepAngle)) fit();
      else orient();
    }
    displayed = index;
    geometryCache.trim(index);
    activeMesh.set(geometryCache.peek(index) ?? null);
    memory.set(geometryCache.usage(index));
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
      message: `Placa ${index + 1}/${current.plates.length} (${current.plates[index].name}) — ${triangleCount} triângulos`,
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
    overlay = { kind: "loading", text: `Carregando placa ${selected} de ${current.plates.length}…` };
    status.set({ state: "loading", message: `Carregando placa ${selected}/${current.plates.length}…` });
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
        memory.set(geometryCache.usage(selected));
      }
    } catch (error) {
      if (project !== current || get(plateIndex) !== index + 1) return;
      if (prefetch) retrySelected = true;
      else {
        const message = error instanceof Error ? error.message : String(error);
        // Keep the selector and stats in sync with the last successful plate.
        plateIndex.set(displayed + 1);
        overlay = { kind: "message", text: `Falha ao carregar a placa ${index + 1}:\n${message}\nEsc para fechar` };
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
    if (!canUseShortcut(e)) return;
    const k = e.key.toLowerCase();
    if (k === "escape") {
      detailsOpen.set(false);
      if (project && overlay?.kind === "message") overlay = null;
    }
    else if (k === "g") showGrid.update(value => !value);
    else if (!$activeMesh || loading) return;
    else if (k === "f") fit();
    else if (k === "home") orient();
    else if (k === "i") detailsOpen.update(value => !value);
    else if (plates && k === "pageup") prevPlate();
    else if (plates && k === "pagedown") nextPlate();
    else return;
    e.preventDefault();
  }

  function clearModel(retainPreview = false) {
    clearTimeout(prefetchTimer);
    loadRequest.invalidate();
    if (activeSession) void closeNativeModel(activeSession).catch(() => {});
    activeSession = null;
    project = null;
    if (retainPreview) geometryCache.retainOnly(displayed);
    else {
      handle?.setModel(null);
      geometryCache.clear();
    }
    activeMesh.set(null);
    meshData.set(null);
    fileSize.set(0);
    plateIndex.set(0);
  }

  async function openFile(path: string) {
    const isCurrent = loadRequest.start();
    const sessionId = crypto.randomUUID();
    activeSession = sessionId;
    status.set({ state: "loading", message: `Carregando ${path}…` });
    overlay = { kind: "loading", text: "Carregando modelo…" };
    try {
      const result = await beginNativeModel(path, sessionId);
      if (!isCurrent()) {
        void closeNativeModel(sessionId).catch(() => {});
        return;
      }
      handle?.setModel(null);
      geometryCache.clear();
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
        status.set({ state: "ready", message: "Modelo carregado" });
      }
    } catch (error) {
      if (!isCurrent()) {
        void closeNativeModel(sessionId).catch(() => {});
        return;
      }
      clearModel();
      const message = error instanceof Error ? error.message : String(error);
      status.set({ state: "error", message });
      overlay = { kind: "message", text: `Falha ao abrir:\n${path}\n${message}` };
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
        clearModel(!!path);
        if (path) void openFile(path);
        else {
          overlay = { kind: "message", text: noModel };
          status.set({ state: "empty", message: "Nenhum arquivo aberto" });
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
      controls?.dispose();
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

  // OrbitControls caches the camera up vector at construction. Recreate it
  // after a roll so subsequent mouse drags follow the new screen axes.
  function reorient(direction: Vector3, up: Vector3) {
    if (!handle || !controls) return;
    const target = controls.target.clone();
    controls.dispose();
    const camera = handle.camera;
    camera.position.copy(direction).add(target);
    camera.up.copy(up);
    controls = createControls(camera, canvas);
    controls.target.copy(target);
    controls.addEventListener("change", invalidate);
    controls.update();
    invalidate();
  }

  function orient(direction = new Vector3(.65, -1, .92)) {
    // At either pole, use an in-plane up vector to keep the view upright.
    const vertical = direction.x === 0 && direction.y === 0;
    reorient(direction, vertical ? new Vector3(0, Math.sign(direction.z), 0) : new Vector3(0, 0, 1));
    fit();
  }

  function rotate(axis: number, sign: number) {
    if (!handle || !controls) return;
    const { camera } = handle;
    const angle = sign * (axis === 2 ? 90 : $rotationStep) * Math.PI / 180;
    const around = new Vector3().setFromMatrixColumn(camera.matrixWorld, axis);
    const up = new Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    const direction = camera.position.clone().sub(controls.target);
    reorient(direction.applyAxisAngle(around, angle), up.applyAxisAngle(around, angle));
  }

  function zoom(scale: number) {
    if (!handle || !controls) return;
    const { camera } = handle;
    const delta = camera.position.clone().sub(controls.target);
    delta.setLength(Math.min(camera.far / 2, Math.max(camera.near * 2, delta.length() * scale)));
    camera.position.copy(controls.target).add(delta);
    controls.update();
    invalidate();
  }
</script>

<div class="viewport-wrap">
  <canvas bind:this={canvas}></canvas>
  <div class="top">
    <strong class="filename" title={$selectedPath ?? ""}>{$selectedPath ? basename($selectedPath) : ""}</strong>
    {#if $activeMesh}
      <nav aria-label="Exibição">
        <button class:active={$renderMode === "solid"} aria-pressed={$renderMode === "solid"} on:click={() => renderMode.set("solid")}>
          <FileIcon size={18}/> Sólido
        </button>
        <button class:active={$renderMode === "wireframe"} aria-pressed={$renderMode === "wireframe"} on:click={() => renderMode.set("wireframe")}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 22 7.5V17L12 22 2 17V7.5Z M2 7.5 12 13 22 7.5 M12 13V22 M2 17L12 2 22 17"/></svg>
          Malha
        </button>
      </nav>
      <button title="Detalhes (I)" aria-label="Detalhes" aria-expanded={$detailsOpen} on:click={() => detailsOpen.set(!$detailsOpen)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 11V17 M12 7V7.5"/></svg>
        <span>Detalhes</span>
      </button>
    {/if}
  </div>
  {#if plates}
    <nav class="plates" aria-label="Placas de impressão">
      <button aria-label="Placa anterior" title="Placa anterior (Page Up)" disabled={loading} on:click={prevPlate}>‹</button>
      <div class="choice" title={plates[shownIndex - 1].name}>
        <b aria-live="polite">Placa {shownIndex} de {plates.length} ▾</b>
        <span class="filename">{plates[shownIndex - 1].name}</span>
        <select aria-label="Escolher placa" disabled={loading} value={shownIndex}
          on:change={e => {
            const next = Number(e.currentTarget.value);
            if (project) project.direction = next < shownIndex ? -1 : 1;
            plateIndex.set(next);
            e.currentTarget.blur();
          }}>
          {#each plates as plate, i}
            <option value={i+1}>{i+1} · {plate.name}</option>
          {/each}
        </select>
      </div>
      <button aria-label="Próxima placa" title="Próxima placa (Page Down)" disabled={loading} on:click={nextPlate}>›</button>
    </nav>
  {/if}
  {#if $activeMesh}
    <ViewCube bind:this={cube} {orient} {rotate}/>
    <nav class="dock" aria-label="Câmera">
      <button title="Enquadrar (F)" on:click={fit}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9V3H9 M15 3H21V9 M21 15V21H15 M9 21H3V15 M8 8H16V16H8Z"/></svg>
        Enquadrar
      </button>
      <i></i>
      <button title="Afastar" aria-label="Afastar" on:click={() => zoom(1.25)}>−</button>
      <button title="Aproximar" aria-label="Aproximar" on:click={() => zoom(.8)}>+</button>
      <i></i>
      <button title="Grade (G)" class:active={$showGrid} aria-pressed={$showGrid} on:click={() => showGrid.set(!$showGrid)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3H21V21H3Z M9 3V21 M15 3V21 M3 9H21 M3 15H21"/></svg>
        Grade
      </button>
    </nav>
    {#if $detailsOpen}<RightProps />{/if}
  {/if}
  {#if overlay}
    <div class="overlay" class:loading-overlay={loading} role="status">
      <div class="loading-card">
        {#if loading}<span class="loading-spinner" aria-hidden="true"></span>
        {:else if !$selectedPath}<FileIcon size={40} />{/if}
        <span>{overlay.text}</span>
      </div>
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
    width: min(90%, 360px);
    max-height: 70%;
    overflow: auto;
    padding: 24px 16px;
    background: var(--panel);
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
</style>
