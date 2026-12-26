# Native viewer benchmark

Windows/WebView2, Node 22+, Rust and the installed project dependencies are required.

```powershell
node node_modules/vite/bin/vite.js build --config tools/benchmark/vite.config.ts
cargo build --release --manifest-path src-tauri/Cargo.toml
node tools/benchmark/run.mjs "$env:TEMP/viewer3d-benchmark" 3
```

The runner launches a fresh release app for every sample/repetition, connects to
its local WebView2 debugging endpoint, and opens the separately built benchmark
page. The regular application build does not include this page. It uses the
existing native commands, binary decoder, scene, materials, camera fitting and
orbit controls. For comparison with the original measurements, this pipeline
test deliberately copies positions, recomputes normals and eagerly loads and
retains all plates.

To check the current application's on-demand behavior, use the same release
build with `--app`:

```powershell
node tools/benchmark/run.mjs "$env:TEMP/viewer3d-app-benchmark" 3 --app
```

This variant opens the real Svelte application and supplies a local path in
place of opening the OS file picker. It verifies one idle prefetch, no idle
draws, and a visit to the prefetched plate without another request. Use
`--app-cold` instead of `--app` to visit the same plate immediately without a
prefetch, or `--app-priority` to select a different plate while prefetch is in
flight. These variants also exercise zoom and visual settings. The UI's draw
timings measure submission, not GPU completion.

To isolate raw IPC from parsing, encoding, and geometry preparation:

```powershell
cargo build --release --features ipc-benchmark --manifest-path src-tauri/Cargo.toml
node tools/benchmark/run.mjs "$env:TEMP/viewer3d-ipc-benchmark" 3 --ipc
```

The `ipc-benchmark` feature adds a local benchmark command that hands a
prebuilt packet to the same Tauri raw response mechanism as mesh loading.
Packet allocation occurs in a separate call outside the timer. The timed
command still includes normal dispatch, response transfer, allocation in the
WebView, and callback completion. The empty response measures the fixed
round-trip cost. The command is not registered in normal builds.

If the checkout has no `src-tauri/icons/icon.ico`, a temporary Windows default
icon can be supplied without changing the application's configuration:

```powershell
Add-Type -AssemblyName System.Drawing
$icon = Join-Path $env:TEMP "viewer3d-benchmark.ico"
$stream = [System.IO.File]::Create($icon)
[System.Drawing.SystemIcons]::Application.Save($stream)
$stream.Dispose()
$env:TAURI_CONFIG = @{ bundle = @{ icon = @($icon) } } | ConvertTo-Json -Depth 4 -Compress
# Run cargo build above in this shell.
```

## Measurements and boundaries

- Native JSONL: file read/project open, plate parsing, packet encoding, and total
  measured worker time. Diagnostics are enabled only by
  `VIEWER3D_BENCHMARK_LOG`; normal app runs do not write logs.
- `invokeMs` includes native work, scheduling, response transfer and JS callback
  dispatch. Subtracting `workerMs` gives **unattributed round-trip overhead**,
  not a pure IPC bandwidth measurement (logging and cleanup also contribute).
- First frame: starts at the load request and ends after a synchronous one-pixel
  `gl.readPixels()` GPU readback. Its additional cost is reported separately;
  `gl.finish()` alone is not a reliable completion barrier in all browsers.
  A second value includes two animation
  frames, allowing presentation. Neither measures physical screen scanout.
  Startup/scene initialization is excluded.
- All plates: progressive sequential loading with the first plate rendering
  continuously in the background, followed by native session closure.
- Idle/orbit: 30 warm-up frames, then 180 measured animation-frame intervals.
  Both first and largest plates are tested in solid mode. FPS is display-paced,
  not an uncapped throughput benchmark. Submission times are CPU times.
- Geometry: copy, normals, camera fitting, first render submission and GPU readback.
- Memory: Windows private committed bytes summed over the native app and its
  WebView2 descendant processes. Nominal sampling is 100 ms, with process-tree
  discovery every second; actual maximum gaps are recorded. Sampled peaks are
  lower bounds. Summed working sets can double-count shared pages. GPU VRAM is
  not measured. Exact retained/active geometry buffer sizes are also recorded.

Each repetition uses a new app process but reuses the WebView profile. OS file
caches are not flushed: results are **not cold-disk measurements**. The viewport
is 960×640 CSS pixels and uses the app's pixel-ratio cap. The page excludes Svelte
UI/store updates and is a controlled pipeline benchmark, not a stopwatch of the
complete file-picker interaction. A debugger and memory sampler are attached.

Raw output is `results.json` plus per-run native/memory JSONL files and screenshots.
Run `node tools/benchmark/summarize.mjs path/to/results.json` for aggregate statistics.
The runner
closes only the app process trees it launches. The local debugging port defaults
to 19327 (`VIEWER3D_BENCHMARK_PORT` overrides it).
