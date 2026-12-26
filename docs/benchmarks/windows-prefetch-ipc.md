# Windows follow-up: adjacent-plate prefetch and raw IPC

Same Windows machine and local samples as the [on-demand benchmark](windows-on-demand.md).
Measurements are three release runs per case. The UI probe drives the real
Tauri application; draw times end at submission and exclude GPU readback.

## Adjacent-plate prefetch

The viewport schedules one neighbor after 750 ms without a redraw, initially
forward and thereafter in the most recent navigation direction. It only
uses spare space in the existing CPU geometry cache; it does not evict
visited plates to make room. A speculative packet too large for the budget is
rejected before encoding/transfer. Selecting another plate cancels speculative
parsing cooperatively. Selecting the in-flight neighbor joins its request.
The prefetched geometry is prepared on the CPU; its first draw still uploads
buffers to the GPU.

| Bambu 3MF, plate 1 → plate 2 | Immediate selection | After prefetch |
|---|---:|---:|
| Click → first draw of plate 2 | 651 ms (649–657) | **14.4 ms** (14.2–15.3) |
| Sampled peak app + WebView private memory | 694 MiB (688–709) | 682 MiB (650–693) |

Both paths load the same two plates. The prefetched path moves work before
the click, rather than making the parse itself faster. There were no draws
while waiting and no second plate request on the prefetched click. In the
priority test, selecting plate 9 during the plate 2 prefetch prevented any
plate 2 geometry from being delivered; plate 9 drew after 1.02 s median
(963–1,057 ms). The STL sent no speculative requests.

The memory figures are sampled process-private bytes and exclude a complete
GPU memory accounting. The ranges do not establish a memory reduction, but
the measured prefetched workflow did not increase the sampled peak. A
prefetch can use memory earlier than an immediate-demand workflow and can
still incur some transient native parsing work if it is abandoned.

## Prebuilt raw IPC packets

The opt-in `ipc-benchmark` build prepares each packet in a separate command.
Timing starts only when the prebuilt buffer is requested. The response uses
the same transport as model geometry, without file reads, parsing, encoding,
or Three.js geometry preparation. Each fresh process discards the first
measurement at each size, then times seven transfers.

| Raw payload | Median of three run medians | Range of run medians |
|---|---:|---:|
| Empty control | 0.8 ms | 0.7–0.8 ms |
| 3.91 MiB (STL-sized) | 28.3 ms | 28.1–29.9 ms |
| 15.52 MiB (first 3MF plate) | 107 ms | 107–132 ms |
| 42.01 MiB (largest 3MF plate) | 282 ms | 239–285 ms |

The increasing cost is present without parsing and is consistent with much
of the roughly 1 s of overhead observed across all nine 3MF commands. The
timer covers Tauri/WebView2 dispatch, buffer transfer and response delivery;
it does not identify which native or WebView copies dominate. No production
protocol changes were made.

[Reproduce the benchmarks](../../tools/benchmark/README.md). The runner
writes raw results and process logs to the selected local output directories.
An additional smoke run from the final build passed all four probes, with
661 ms cold and 14.6 ms prefetched. Its largest-packet median was 219 ms,
illustrating the variability of this transfer.
