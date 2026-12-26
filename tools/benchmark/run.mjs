// Windows/WebView2 runner. Node >=22; no additional npm dependencies.
import { spawn, execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";

const root = process.cwd();
const output = path.resolve(process.argv[2] ?? "benchmark-results");
const repetitions = Number(process.argv[3] ?? 3);
const mode = process.argv[4];
const probeApp = ["--app", "--app-cold", "--app-priority"].includes(mode);
const probeIpc = mode === "--ipc";
const appProbe = probeApp ? await readFile(new URL("./app-probe.js", import.meta.url), "utf8") : null;
const port = Number(process.env.VIEWER3D_BENCHMARK_PORT ?? 19327);
if (!Number.isSafeInteger(repetitions) || repetitions < 1) throw new Error("Invalid repetitions");
await mkdir(output, { recursive: true });

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    ws.addEventListener("message", ({ data }) => {
      const message = JSON.parse(data);
      const request = this.pending.get(message.id);
      if (!request) return;
      this.pending.delete(message.id);
      clearTimeout(request.timer);
      if (message.error) request.reject(new Error(JSON.stringify(message.error)));
      else request.resolve(message.result);
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }, 300_000);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evaluate(expression) {
    const response = await this.send("Runtime.evaluate", {
      expression, awaitPromise: true, returnByValue: true,
    });
    if (response.exceptionDetails) throw new Error(JSON.stringify(response.exceptionDetails));
    return response.result.value;
  }
}

async function ready(fn, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  let error;
  while (Date.now() < deadline) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (e) { error = e; }
    await delay(100);
  }
  throw new Error(`Readiness timed out: ${error ?? "condition not met"}`);
}

async function jsonl(filename) {
  return (await readFile(filename, "utf8")).trim().split(/\r?\n/).filter(Boolean).map(JSON.parse);
}

const results = [];
for (const sample of probeIpc ? ["ipc"] : ["big_stl_file.stl", "big_bambu_3mf_file.3mf"]) {
  for (let round = 1; round <= repetitions; round++) {
    const stem = `${sample}-${round}`;
    const nativeLog = path.join(output, `${stem}-native.jsonl`);
    const memoryLog = path.join(output, `${stem}-memory.jsonl`);
    await writeFile(nativeLog, "");
    const app = spawn(path.join(root, "src-tauri/target/release/viewer3d.exe"), [], {
      cwd: root,
      env: {
        ...process.env,
        VIEWER3D_BENCHMARK_LOG: nativeLog,
        WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
        WEBVIEW2_USER_DATA_FOLDER: path.join(output, "webview-profile"),
      },
      stdio: "ignore",
    });
    const appExited = once(app, "exit");
    app.on("error", (error) => console.error(error));
    const memory = spawn("pwsh", [
      "-NoProfile", "-File", path.join(root, "tools/benchmark/memory.ps1"),
      "-RootProcessId", String(app.pid), "-Output", memoryLog,
    ], { stdio: ["ignore", "ignore", "inherit"] });
    const memoryExited = once(memory, "exit");
    let cdp;
    try {
      const target = await ready(async () => {
        const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
        return targets.find((target) => target.type === "page" && target.url.includes("tauri.localhost"));
      });
      const socket = new WebSocket(target.webSocketDebuggerUrl);
      await once(socket, "open");
      cdp = new CDP(socket);
      await cdp.send("Page.enable");
      if (appProbe) await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: appProbe });
      const url = new URL(probeApp ? "/" : "/tools/benchmark/index.html", target.url).href;
      await cdp.send("Page.navigate", { url });
      await ready(() => cdp.evaluate(probeApp
        ? `!!window.viewerAppProbe && !!document.querySelector(".viewport-wrap canvas")`
        : "window.viewerBenchmark?.ready"));
      await cdp.send("HeapProfiler.collectGarbage");
      // Allow process discovery and a baseline sample before loading.
      await delay(1500);
      const startedAt = Date.now();
      console.log(`Running ${sample}, round ${round}`);
      const probe = probeApp ? "viewerAppProbe" : probeIpc ? "viewerIpcBenchmark" : "viewerBenchmark";
      const result = await cdp.evaluate(
        `window.${probe}.run(${JSON.stringify(path.join(root, "samples", sample))}, ${round}, ${JSON.stringify(mode)})`,
      );
      const endedAt = Date.now();
      const screenshot = await cdp.send("Page.captureScreenshot", { format: "png" });
      await writeFile(path.join(output, `${stem}.png`), Buffer.from(screenshot.data, "base64"));
      await delay(200);
      const samples = await jsonl(memoryLog);
      const during = samples.filter((s) => s.timestamp >= startedAt && s.timestamp <= endedAt);
      const total = (sample, key) => sample.processes.reduce((sum, p) => sum + p[key], 0);
      const baseline = samples.filter((s) => s.timestamp < startedAt).at(-1);
      const loading = during.filter((s) => s.timestamp <= startedAt + (result.allPlatesMs ?? result.firstDrawMs));
      result.memory = {
        baselinePrivateBytes: baseline ? total(baseline, "privateBytes") : null,
        peakPrivateBytes: Math.max(...during.map((s) => total(s, "privateBytes"))),
        peakLoadingPrivateBytes: loading.length ? Math.max(...loading.map((s) => total(s, "privateBytes"))) : null,
        peakWorkingSetBytes: Math.max(...during.map((s) => total(s, "workingSetBytes"))),
        peakNativePrivateBytes: Math.max(...during.map((s) => s.processes.find((p) => p.pid === app.pid)?.privateBytes ?? 0)),
        sampleCount: during.length,
        maxSampleGapMs: Math.max(...during.slice(1).map((s, i) => s.timestamp - during[i].timestamp)),
        nativePid: app.pid,
      };
      result.native = await jsonl(nativeLog);
      result.startedAt = startedAt;
      result.endedAt = endedAt;
      results.push(result);
      await writeFile(path.join(output, "results.json"), JSON.stringify(results, null, 2));
      console.log(JSON.stringify({
        sample, round, firstFrameMs: result.firstGpuCompleteMs ?? result.firstDrawMs,
        coldNextMs: result.coldNextMs, prefetchedNextMs: result.prefetchedNextMs,
        cancelledToSelectionMs: result.cancelledToSelectionMs,
        allPlatesMs: result.allPlatesMs, peakPrivateMiB: result.memory.peakPrivateBytes / 1024 ** 2,
        orbitFps: result.orbit?.fps, packets: result.packets?.map(({ bytes, medianMs }) => ({ bytes, medianMs })),
      }));
    } finally {
      cdp?.ws.close();
      if (app.exitCode === null) {
        execFileSync("taskkill", ["/PID", String(app.pid), "/T", "/F"], { stdio: "ignore" });
      }
      await appExited;
      await memoryExited;
    }
  }
}
console.log(`Results saved to ${path.join(output, "results.json")}`);
