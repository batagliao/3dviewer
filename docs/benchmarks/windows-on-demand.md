# Windows follow-up: on-demand plates and rendering

Same files and machine as the [baseline](2026-12-26-windows.md). Both sets below
use three fresh release processes per sample; OS file caches were not flushed.

## Comparable pipeline benchmark

This variant still eagerly loads all nine plates and uses the original frontend
geometry preparation, to isolate the effect of the Rust and packet changes.

| 3MF metric (median) | Baseline | Updated |
|---|---:|---:|
| First completed frame at 960×640 | 617 ms | 406 ms |
| All plates loaded | 5.83 s | 3.42 s |
| Native parsing across all plates | 4.54 s | 2.26 s |
| Packet encoding across all plates | 93 ms | 54 ms |
| Command time outside measured native work | 1.09 s | 1.02 s |
| Sampled app + WebView peak private memory | 1,166 MiB | 903 MiB |
| Sampled native process peak private memory | 720 MiB | 408 MiB |

The STL parser did not change. Its first-frame times were 274–343 ms, versus
268–349 ms in the baseline; this test did not demonstrate a speedup for it.
Both samples still orbited at about 144 FPS in the display-paced pipeline test.

## Actual app

The UI probe uses the real 668×736 viewport and measures through draw
submission rather than GPU readback. These timings are not directly comparable
to the pipeline table.

- The 3MF opened to plate 1 in **380 ms median** (377–399 ms). No other plate
  was requested while the viewport was idle. Initial transfer was 15.5 MiB
  rather than loading another 138.6 MiB automatically.
- Visiting plate 9 for the first time took **1.05 s median** (925–1,100 ms).
  Revisiting it after returning to plate 1 took **4.9 ms median** (2.5–6.4 ms)
  without another native request.
- Both samples produced **zero viewport draws** in a one-second idle window
  after loading. Zoom and visual settings still produced redraws.
- Sampled app + WebView peak during the 3MF UI scenario was 814 MiB median
  (787–871 MiB). This scenario opens plate 1, visits plate 9 and toggles render
  settings; it does not visit all nine plates.

For the real UI's two 3MF requests, response-body reads took roughly 10–14 ms
for the first plate and 27–32 ms for plate 9. The remaining round-trip cost
includes work before JavaScript receives the response headers, so timing body
reads alone does not isolate the WebView transfer. The binary protocol is
unchanged; the gain in the app comes from skipping unsolicited requests and
reusing prepared geometry when revisiting cached plates.

[Reproduction instructions](../../tools/benchmark/README.md). The runner
writes raw pipeline and UI results to the selected local output directories.
