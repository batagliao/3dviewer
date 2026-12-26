// Controlled benchmark: real Tauri commands and the application's scene/controls.
// The HTML is only included when building with tools/benchmark/vite.config.ts.
import * as THREE from "three";
import { invoke } from "@tauri-apps/api/core";
import { decodeNativeMesh } from "../../src/lib/3d/nativeLoader";
import { createScene } from "../../src/lib/3d/scene";
import { createControls } from "../../src/lib/3d/controls";
import { fitCameraToObject } from "../../src/lib/3d/metrics";
import type { MeshData } from "../../src/lib/3d/types";

const canvas = document.querySelector("canvas")!;
const handle = createScene(canvas);
const controls = createControls(handle.camera, canvas);
const gl = handle.renderer.getContext();
const debug = gl.getExtension("WEBGL_debug_renderer_info");
const nextFrame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));
const now = () => performance.now();
const status = (text: string) => { document.querySelector("#status")!.textContent = text; };
const percentile = (values: number[], fraction: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)];
};

let retained: MeshData[] = [];

async function load(session: string, path: string, plate: number) {
  const start = now();
  const buffer = plate === 0
    ? await invoke<ArrayBuffer>("begin_model_load", { path, sessionId: session })
    : await invoke<ArrayBuffer>("load_model_plate", { sessionId: session, index: plate });
  const received = now();
  const result = decodeNativeMesh(buffer);
  return {
    result,
    timing: { plate, invokeMs: received - start, decodeMs: now() - received, responseBytes: buffer.byteLength },
  };
}

function show(mesh: MeshData) {
  // Same geometry operations as Viewport.showPlate / meshDataToGeometry.
  const start = now();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(mesh.positions.slice(), 3));
  if (mesh.uvs) geo.setAttribute("uv", new THREE.BufferAttribute(mesh.uvs.slice(), 2));
  const copied = now();
  geo.computeVertexNormals();
  const normals = now();
  const previous = handle.mesh?.geometry;
  handle.setModel(geo);
  previous?.dispose();
  fitCameraToObject(handle.camera, controls, handle.mesh!);
  const fitted = now();
  handle.renderer.render(handle.scene, handle.camera);
  const submitted = now();
  // Synchronous readback forces completion; gl.finish() alone may be optimized
  // to a flush by browser implementations. Keep this extra benchmark cost separate.
  const pixel = new Uint8Array(4);
  gl.readPixels(canvas.width >> 1, canvas.height >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  const readback = now();
  const error = gl.getError();
  if (gl.isContextLost() || error !== gl.NO_ERROR) throw new Error(`WebGL error: ${error}`);
  return {
    copyMs: copied - start,
    normalsMs: normals - copied,
    fitAndSetMs: fitted - normals,
    renderSubmitMs: submitted - fitted,
    gpuReadbackMs: readback - submitted,
    geometryAndFirstRenderMs: now() - start,
  };
}

async function frames(orbit: boolean, count = 180) {
  controls.autoRotate = orbit;
  const intervals: number[] = [];
  const submissions: number[] = [];
  let previous = await nextFrame();
  for (let i = 0; i < count + 30; i++) {
    const current = await nextFrame();
    controls.update();
    const start = now();
    handle.renderer.render(handle.scene, handle.camera);
    if (i >= 30) {
      intervals.push(current - previous);
      submissions.push(now() - start);
    }
    previous = current;
  }
  controls.autoRotate = false;
  return {
    frames: count,
    fps: 1000 / (intervals.reduce((a, b) => a + b, 0) / count),
    intervalMedianMs: percentile(intervals, 0.5),
    intervalP95Ms: percentile(intervals, 0.95),
    submitMedianMs: percentile(submissions, 0.5),
    submitP95Ms: percentile(submissions, 0.95),
  };
}

async function run(path: string, round: number) {
  retained = [];
  const session = crypto.randomUUID();
  status(`Loading ${path} (round ${round})`);
  const start = now();
  try {
    const first = await load(session, path, 0);
    retained.push(first.result.mesh);
    const firstGeometry = show(first.result.mesh);
    const firstGpuCompleteMs = now() - start;
    // Two RAFs match the app's yield before loading remaining plates. This is
    // a presentation opportunity, not a measurement of physical display scanout.
    await nextFrame();
    await nextFrame();
    const firstPresentationOpportunityMs = now() - start;
    const loads = [first.timing];
    const plateCount = Math.max(1, first.result.plates.length);
    let backgroundFrames = 0;
    let raf = 0;
    const render = () => {
      controls.update();
      handle.renderer.render(handle.scene, handle.camera);
      backgroundFrames++;
      raf = requestAnimationFrame(render);
    };
    raf = requestAnimationFrame(render);
    try {
      for (let i = 1; i < plateCount; i++) {
        const loaded = await load(session, path, i);
        retained.push(loaded.result.mesh);
        loads.push(loaded.timing);
      }
    } finally {
      cancelAnimationFrame(raf);
    }
    await invoke("close_model_session", { sessionId: session });
    const allPlatesMs = now() - start;
    const idle = await frames(false);
    const orbit = await frames(true);
    let largest = 0;
    for (let i = 1; i < retained.length; i++) {
      if (retained[i].triangleCount > retained[largest].triangleCount) largest = i;
    }
    const largestGeometry = show(retained[largest]);
    const largestOrbit = await frames(true);
    const result = {
      path, round, session,
      fileBytes: first.result.fileSize,
      plateCount,
      triangles: retained.map((mesh) => mesh.triangleCount),
      firstGpuCompleteMs, firstPresentationOpportunityMs, allPlatesMs,
      firstGeometry, largestPlate: largest, largestGeometry,
      loads, idle, orbit, largestOrbit, backgroundFrames,
      retainedGeometryBytes: retained.reduce((sum, mesh) => sum + mesh.positions.byteLength + (mesh.uvs?.byteLength ?? 0), 0),
      activeGeometryBytes: Object.values(handle.mesh!.geometry.attributes).reduce((sum, attribute) => sum + attribute.array.byteLength, 0),
      renderer: {
        vendor: debug ? gl.getParameter(debug.UNMASKED_VENDOR_WEBGL) : null,
        device: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : null,
        width: canvas.width, height: canvas.height,
        devicePixelRatio: window.devicePixelRatio,
        drawCalls: handle.renderer.info.render.calls,
        renderedTriangles: handle.renderer.info.render.triangles,
        contextLost: gl.isContextLost(),
      },
      userAgent: navigator.userAgent,
    };
    status(JSON.stringify(result, null, 2));
    return result;
  } finally {
    await invoke("close_model_session", { sessionId: session });
  }
}

Object.assign(window, {
  viewerBenchmark: {
    run,
    ready: true,
    clear() {
      retained = [];
      const previous = handle.mesh?.geometry;
      handle.setModel(null);
      previous?.dispose();
      handle.renderer.render(handle.scene, handle.camera);
    },
  },
  viewerIpcBenchmark: {
    ready: true,
    async run(_path: string, round: number) {
      const packets = [];
      // Control, STL, first 3MF plate, and largest 3MF plate packet sizes.
      for (const bytes of [0, 4_094_896, 16_272_856, 44_050_860]) {
        const samplesMs = [];
        for (let i = 0; i < 8; i++) {
          await invoke("benchmark_ipc_packet", { prepareBytes: bytes });
          const start = now();
          const buffer = await invoke<ArrayBuffer>("benchmark_ipc_packet");
          const elapsed = now() - start;
          const view = new Uint8Array(buffer);
          if (view.byteLength !== bytes || (bytes && (view[0] !== 0xa5 || view[bytes - 1] !== 0xa5))) {
            throw new Error(`Unexpected IPC benchmark response for ${bytes} bytes`);
          }
          if (i > 0) samplesMs.push(elapsed);
          // Let the WebView schedule work between packets, outside the timer.
          await nextFrame();
        }
        packets.push({ bytes, samplesMs, medianMs: percentile(samplesMs, 0.5) });
      }
      status(JSON.stringify(packets, null, 2));
      return { round, packets };
    },
  },
});
