# LightQube

**Browse 3D models like photos.** Open a folder and use ↑ and ↓ to flip through STL, OBJ, 3MF, and STEP files before you open your slicer. LightQube runs locally on Windows, macOS, and Linux.

LightQube opens in English (US) by default. In **Preferences → Language**, choose **Português (Brasil)** or **Follow System**. Changes take effect immediately and are saved for next time.

[Visit the website](https://batagliao.github.io/lightqube/) · [Download LightQube](https://github.com/batagliao/lightqube/releases/latest) · [Watch the 12-second demo](https://batagliao.github.io/lightqube/#demo)

**macOS** — The DMG contains a universal app for Apple silicon and Intel Macs. The app has an ad hoc signature and has not been notarized by Apple.

![LightQube showing a gear selected from a folder of 3D models](website/browse.png)

## Find the right part

Press `/` to filter by filename. Keep the same camera angle as you switch between revisions, or drag to inspect a part from any angle. For multi-plate 3MF projects, step through the plates to see which parts go together.

| Filter a folder by filename | Check dimensions and triangle count |
| --- | --- |
| ![Seven vase designs matching the filter](website/filter.png) | ![Dimensions and mesh details for the selected vase](website/details.png) |

## Try a different face on the print bed

Choose **Select face** on the toolbar, then click a flat face to rest it on the bed. Orbit the camera to check the result, try another face, or restore the original orientation.

[![LightQube highlighting a triangle on the side of a bracket](website/face-selection.png)](https://batagliao.github.io/lightqube/#placement)

[Watch face selection and try the interactive bracket](https://batagliao.github.io/lightqube/#placement)

## Run from source

LightQube uses Tauri, Svelte, and Three.js.

```sh
npm install
npm run tauri:dev
```

On Wayland (e.g. CachyOS/KDE) WebKitGTK can crash with
`Error 71 (Protocol error) dispatching to Wayland display`.
The app handles this in code (`apply_linux_webview_workarounds` in
`src-tauri/src/lib.rs`, called from `src-tauri/src/main.rs` before GTK
initializes): on native Wayland it sets `WEBKIT_DISABLE_DMABUF_RENDERER=1`
for its own process, so plain `npm run tauri dev` just works. An explicitly
exported `WEBKIT_DISABLE_DMABUF_RENDERER` is always respected. X11 sessions
are untouched, and no XWayland is forced.

Fallback (plain XWayland) if you ever need it:

```sh
npm run tauri:dev:linux
# = GDK_BACKEND=x11 WEBKIT_DISABLE_DMABUF_RENDERER=1 tauri dev
```

## Checks

```sh
npm run check    # svelte-check
npm run test     # vitest (frontend)
npm run build    # vite build -> dist/
cargo test --manifest-path src-tauri/Cargo.toml
```

## Releases

Update the version in `src-tauri/tauri.conf.json`, `package.json`, and
`src-tauri/Cargo.toml` together with both lockfiles. Run
`node scripts/check-version.mjs` and merge the bump into `main` before
tagging the merged commit. For example, for version `0.3.0`:

```sh
git fetch origin main
git tag v0.3.0 origin/main
git push origin v0.3.0
```

GitHub Actions uploads a universal macOS `.dmg`, a Windows x64 `-setup.exe`,
and Linux x64 `.deb` and `.AppImage` packages to a draft release. Publish the
draft after all three jobs pass. To rerun packaging for a tag that already
contains this workflow, use `gh workflow run release.yml --ref v0.3.0`.

## Landing page

Run `npx vite website` for local development. Build with
`npx vite build website --base /lightqube/` and preview with
`npx vite preview website --base /lightqube/`.

Choose GitHub Actions in Settings → Pages. The Pages workflow publishes
`website/dist` on relevant pushes to main, manual runs and release changes.
The build reads GitHub's latest published release and lists only available
installers. To preview those links locally after building, run
`gh api repos/batagliao/lightqube/releases/latest | node website/downloads.mjs`
before starting the preview. Without this step the page links to GitHub's
latest release.

## Layout

- `src/lib/3d/` — binary model-response decoder, scene, controls, metrics, and legacy JavaScript adapters
- `src/lib/fs/` — lazy tree helpers + Tauri invoke wrappers
- `src/lib/stores/app.ts` — selection, mesh data, render mode, theme, status
- `src/components/` — Toolbar, LeftTree, Viewport, RightProps, StatusBar
- `src-tauri/src/commands/fs.rs` — `list_directory`, `read_model_bytes`, `get_file_info`
- `src-tauri/src/commands/model.rs` — background model loading, binary geometry responses, and 3MF plate sessions
- `src-tauri/src/model/` — Rust STL, OBJ, and 3MF parsers

The `npm run tauri:dev` command prepares the native STEP reader automatically.
The first run requires Git, CMake and a C++ toolchain to download and compile
Open CASCADE. Later runs reuse the reader until its build inputs change.
To test the same sidecar configuration as the installer, run
`npm run tauri dev -- --config src-tauri/tauri.step.conf.json`.
This configuration includes the native Open CASCADE reader in the Tauri app.

The Tauri app parses models in Rust. Multi-plate 3MF projects show the first plate
while the remaining plates load in the background. The JavaScript adapters
remain available for their existing standalone tests and utilities.
