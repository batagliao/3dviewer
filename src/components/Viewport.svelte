<script lang="ts">
  import { t } from "../lib/i18n";
  import { recentFiles } from "../lib/fs/recentFolders";
  import { onMount } from "svelte";
  import { switchProjection } from '../lib/3d/projection';
  import { OrthographicCamera, Vector3, type BufferGeometry } from "three";
  import ViewCube from "./ViewCube.svelte";
  import RightProps from "./RightProps.svelte";
  import FileIcon from "./FileIcon.svelte";
  import MaterialColor from "./MaterialColor.svelte";
  import { basename, canUseShortcut, materialColor, orthographic } from "../lib/ui/preferences";
  import { createScene } from "../lib/3d/scene";
  import { createControls } from "../lib/3d/controls";
  import { alignFace, analyze } from "../lib/3d/placement";
  import { autoEnabled } from "../lib/3d/orientation";
  import { facePicker } from "../lib/3d/facePicker";
  import { PlateGeometryCache } from "../lib/3d/plateGeometry";
  import { beginNativeModel, cancelNativePrefetch, closeNativeModel, loadNativePlate } from "../lib/3d/nativeLoader";
  import type { MeshData } from "../lib/3d/types";
  import { fitCameraToObject } from "../lib/3d/metrics";
  import { createLatestRequest } from "../lib/3d/latestRequest";
  import {
    modelSelection, selectedPath, meshData, fileSize, renderMode, plateIndex, placement,
    showGrid, showAxes, darkMode, status, activeMesh, memory, keepAngle, rotationStep, detailsOpen
  } from "../lib/stores/app";
  import { get } from "svelte/store";

  let cube: ViewCube;
  let canvas: HTMLCanvasElement;
  let handle: ReturnType<typeof createScene> | null = null;
  let controls: ReturnType<typeof createControls> | null = null;
  let raf = 0;
  let overlay: { kind: "message" | "loading"; text: (m: typeof $t) => string } | null = { kind: "message", text: m => m.noModel };
  $: loading = overlay?.kind === "loading";
  let picker: ReturnType<typeof facePicker> | undefined;
  let cancelAnalysis: (() => void) | undefined;
  let hoverFrame = 0;
  let depth = 0;
  $: if (controls) controls.enabled = !loading && !picker;
  $: bedEnabled = $placement.bed;
  $: applyBed(bedEnabled);

  function applyBed(bed: boolean) {
    if (handle?.mesh && handle.mesh.position.z !== (bed ? depth : 0)) {
      handle.mesh.position.z = bed ? depth : 0;
      fit();
    }
  }

  function stopPlacement() {
    cancelAnalysis?.();
    cancelAnalysis = undefined;
    cancelAnimationFrame(hoverFrame);
    hoverFrame = 0;
    picker?.dispose();
    picker = undefined;
    invalidate();
  }

  function restore() {
    stopPlacement();
    const mesh = handle?.mesh;
    if (!mesh) return;
    mesh.quaternion.identity();
    depth = -mesh.geometry.boundingBox!.min.z;
    mesh.position.z = $placement.bed ? depth : 0;
    fit();
  }

  function positionModel(face?: Vector3) {
    stopPlacement();
    const mesh = handle?.mesh;
    if (!mesh) return;
    cancelAnalysis = analyze(mesh, face, (normal, distance) => {
      stopPlacement();
      depth = distance;
      alignFace(mesh, normal, depth, $placement.bed);
      fit();
    }, () => {
      stopPlacement();
      status.set({ state: "error", message: $t.orientError });
    });
  }

  function togglePicker() {
    const active = !!picker;
    stopPlacement();
    if (!active && handle?.mesh) picker = facePicker(handle.mesh, handle.camera, canvas);
  }

  function hover(event: PointerEvent) {
    if (!picker || hoverFrame) return;
    hoverFrame = requestAnimationFrame(() => {
      hoverFrame = 0;
      picker?.pick(event);
      invalidate();
    });
  }

  function selectFace(event: PointerEvent) {
    if (!picker || event.button !== 0) return;
    const normal = picker.pick(event);
    if (normal) positionModel(normal);
  }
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
      stopPlacement();
      handle.setModel(geometry);
      depth = -geometry.boundingBox!.min.z;
      if (!$placement.bed && handle.mesh) handle.mesh.position.z = 0;
      if (get(keepAngle)) fit();
      else orient();
      if (autoEnabled(get(selectedPath) ?? "", get(placement))) positionModel();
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
      message: `${$t.plate} ${index + 1}/${current.plates.length} (${current.plates[index].name}) — ${triangleCount} ${$t.triangleUnit}`,
    });
  }

  async function showPlate(selected: number) {
    const current = project;
    if (!current || selected < 1 || selected > current.plates.length) return;
    stopPlacement();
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
    overlay = { kind: "loading", text: m => `${m.loadingPlate} ${selected} ${m.of} ${current.plates.length}…` };
    status.set({ state: "loading", message: `${$t.loadingPlate} ${selected}/${current.plates.length}…` });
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
        overlay = { kind: "message", text: m => `${m.plateError} ${index + 1}:\n${message}\n${m.dismiss}` };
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

  // Handle an active tool before the file tree consumes Escape to clear its filter.
  function cancelTool(e: KeyboardEvent) {
    if (e.key !== "Escape" || !(picker || cancelAnalysis) || !canUseShortcut(e)) return;
    e.preventDefault();
    stopPlacement();
  }

  function onKey(e: KeyboardEvent) {
    if (!canUseShortcut(e)) return;
    const k = e.key.toLowerCase();
    if (k === "escape") {
      detailsOpen.set(false);
      if (project && overlay?.kind === "message") overlay = null;
    }
    else if (k === "g") showGrid.update(value => !value);
    else if (!$activeMesh || loading) return;
    else if (k === "p" && !e.repeat) toggleProjection();
    else if (k === "f") fit();
    else if (k === "home") orient();
    else if (k === "i") detailsOpen.update(value => !value);
    else if (plates && k === "pageup") prevPlate();
    else if (plates && k === "pagedown") nextPlate();
    else return;
    e.preventDefault();
  }

  function clearModel(retainPreview = false) {
    stopPlacement();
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

  async function openFile(path: string, explicit: boolean) {
    const isCurrent = loadRequest.start();
    const sessionId = crypto.randomUUID();
    activeSession = sessionId;
    status.set({ state: "loading", message: `${$t.loading} ${path}…` });
    overlay = { kind: "loading", text: m => m.loadingModel };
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
        status.set({ state: "ready", message: $t.loaded });
      }
      if (explicit && isCurrent()) recentFiles.visit(path);
    } catch (error) {
      if (!isCurrent()) {
        void closeNativeModel(sessionId).catch(() => {});
        return;
      }
      clearModel();
      const message = error instanceof Error ? error.message : String(error);
      status.set({ state: "error", message });
      overlay = { kind: "message", text: m => `${m.openError}:\n${path}\n${message}` };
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
      orthographic.subscribe(applyProjection),
      plateIndex.subscribe(showPlate),
      modelSelection.subscribe(({ path, explicit }) => {
        clearModel(!!path);
        if (path) void openFile(path, explicit);
        else {
          overlay = { kind: "message", text: m => m.noModel };
          status.set({ state: "empty", message: $t.noFile });
        }
      }),
      materialColor.subscribe(color => scene.setMaterialColor(color)),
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



  function toggleProjection() {
    if (!picker) orthographic.update(value => !value);
  }

  function applyProjection(enabled: boolean) {
    if (!handle || !controls || enabled === (handle.camera instanceof OrthographicCamera)) return;
    const camera = switchProjection(handle.camera, controls.target);
    handle.camera = camera;

    reorient(camera.position.clone().sub(controls.target), camera.up);
  }

  function zoom(scale: number) {
    if (!handle || !controls) return;
    const { camera } = handle;
    if (camera instanceof OrthographicCamera) {
      camera.zoom /= scale;
      camera.updateProjectionMatrix();
      invalidate();
      return;
    }
    const delta = camera.position.clone().sub(controls.target);
    delta.setLength(Math.min(camera.far / 2, Math.max(camera.near * 2, delta.length() * scale)));
    camera.position.copy(controls.target).add(delta);
    controls.update();
    invalidate();
  }
</script>

<div class="viewport-wrap">
  <canvas bind:this={canvas} class:picking={!!picker} on:pointermove={hover} on:pointerdown={selectFace}
    on:pointerleave={() => { if (picker) { cancelAnimationFrame(hoverFrame); hoverFrame = 0; picker.hide(); invalidate(); } }}></canvas>
  <div class="top">
    <strong class="filename" title={$selectedPath ?? ""}>{$selectedPath ? basename($selectedPath) : ""}</strong>
    {#if $activeMesh}
      <button title="" data-tip={$t.detailsTip} aria-label={$t.details} aria-expanded={$detailsOpen} on:click={() => detailsOpen.set(!$detailsOpen)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 11V17 M12 7V7.5"/></svg>
        <span>{$t.details}</span>
      </button>
    {/if}
  </div>
  {#if plates}
    <nav class="plates" aria-label={$t.plates}>
      <button aria-label={$t.previous} data-tip={$t.previousTip} disabled={loading} on:click={prevPlate}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6 9 12 15 18"/></svg></button>
      <div class="choice" title={plates[shownIndex - 1].name}>
        <b aria-live="polite">{$t.plate} {shownIndex} {$t.of} {plates.length} ▾</b>
        <span class="filename">{plates[shownIndex - 1].name}</span>
        <select aria-label={$t.choosePlate} disabled={loading} value={shownIndex}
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
      <button aria-label={$t.next} data-tip={$t.nextTip} disabled={loading} on:click={nextPlate}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6 15 12 9 18"/></svg></button>
    </nav>
  {/if}
  {#if $activeMesh}
    <ViewCube bind:this={cube} {orient} {rotate}/>
    <nav class="dock" aria-label={$t.dock}>
      <button aria-label={$t.fit} data-tip={$t.fitTip} on:click={fit}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9V3H9 M15 3H21V9 M21 15V21H15 M9 21H3V15 M8 8H16V16H8Z"/></svg>
      </button>
      <button data-tip={$t.zoomOut} aria-label={$t.zoomOut} on:click={() => zoom(1.25)}>−</button>
      <button data-tip={$t.zoomIn} aria-label={$t.zoomIn} on:click={() => zoom(.8)}>+</button>
      <i></i>
      <button aria-label={$t.orthographic} data-tip={($orthographic ? $t.perspective : $t.orthographic) + " (P)"}
        class:active={$orthographic} aria-pressed={$orthographic} disabled={!!picker} on:click={toggleProjection}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d={$orthographic ? "M3 4H21V20H3Z M3 9H21 M3 15H21" : "M3 3 21 8V16L3 21Z M3 9 21 11 M3 15 21 13"}/>
        </svg>
      </button>
      <button aria-label={$t.solid} data-tip={$t.solidTip} class:active={$renderMode === "solid"} aria-pressed={$renderMode === "solid"} on:click={() => renderMode.set("solid")}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" stroke="none" d="M12 1 22 6.5 12 12 2 6.5Z M2 8.5 11 13.5V23L2 18Z M13 13.5 22 8.5V18L13 23Z"/></svg>
      </button>
      <button aria-label={$t.wire} data-tip={$t.wireTip} class:active={$renderMode === "wireframe"} aria-pressed={$renderMode === "wireframe"} on:click={() => renderMode.set("wireframe")}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 22 7.5V17L12 22 2 17V7.5Z M2 7.5 12 13 22 7.5 M12 13V22 M2 17L12 2 22 17"/></svg>
      </button>
      <MaterialColor />
      <button aria-label={$t.grid} data-tip={$t.gridTip} class:active={$showGrid} aria-pressed={$showGrid} on:click={() => showGrid.set(!$showGrid)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3H21V21H3Z M9 3V21 M15 3V21 M3 9H21 M3 15H21"/></svg>
      </button>
      <button aria-label={$t.axes} data-tip={$t.axesTip} class:active={$showAxes} aria-pressed={$showAxes} on:click={() => showAxes.set(!$showAxes)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 13V2 M9 5L12 2L15 5 M12 13L3 19 M4 15L3 19L7 20 M12 13L21 19 M20 15L21 19L17 20"/></svg>
      </button>
      <i></i>
      <button disabled={loading} aria-busy={!!cancelAnalysis} aria-label={cancelAnalysis ? $t.stop : $t.auto}
        data-tip={$t.autoTip} on:click={() => cancelAnalysis ? stopPlacement() : positionModel()}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 21H21 M4 13L12 5L17 10L9 18Z M18 2V8 M15 5H21 M20 13V17 M18 15H22"/></svg>
      </button>
      <button disabled={loading} class:active={!!picker} aria-pressed={!!picker} on:click={togglePicker}
        aria-label={$t.selectFace} data-tip={picker ? $t.cancelFace : $t.faceTip}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7L12 2L21 7V17L12 22L3 17Z M3 7L12 12L21 7 M12 12V22"/><path fill="currentColor" d="M3 7L12 12V22L3 17Z"/></svg>
      </button>
      <button disabled={loading} on:click={restore} aria-label={$t.restore} data-tip={$t.restore}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4V10H9 M3 10A9 9 0 1 1 5 18"/></svg>
      </button>
    </nav>
    {#if $detailsOpen}<RightProps />{/if}
  {/if}
  {#if overlay}
    <div class="overlay" class:loading-overlay={loading} role="status">
      <div class="loading-card">
        {#if loading}<span class="loading-spinner" aria-hidden="true"></span>
        {:else if !$selectedPath}<FileIcon size={40} />{/if}
        <span>{overlay.text($t)}</span>
      </div>
    </div>
  {/if}
</div>
<svelte:window on:keydown|capture={cancelTool} on:keydown={onKey} />

<style>
  canvas.picking { cursor:crosshair }
  .top button > * { pointer-events:none }
  .dock button { width:clamp(26px, calc(10cqw - 6px), 36px); height:36px; padding:0 }
  .dock button[aria-busy="true"]::before {
    content:""; position:absolute; bottom:1px; width:16px; height:2px; background:var(--accent);
    opacity:0; animation:busy .7s .35s infinite alternate;
  }
  @keyframes busy { to { opacity:1 } }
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
