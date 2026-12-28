# MeshPeek (Tauri + Svelte + Three.js)

Folder-based preview app for STL / OBJ / 3MF.

## Run

```sh
npm install
npm run tauri dev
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

Push a new `v` tag that matches the version in `src-tauri/tauri.conf.json`.
For example, after setting the version to `0.0.2` and committing it:

```sh
git tag v0.0.2
git push origin v0.0.2
```

GitHub Actions uploads a universal macOS `.dmg`, a Windows x64 `-setup.exe`,
and Linux x64 `.deb` and `.AppImage` packages to a draft release. Publish the
draft after all three jobs pass. To rerun packaging for a tag that already
contains this workflow, use `gh workflow run release.yml --ref v0.0.2`.

## Landing page

Run `npx vite website` for local development. Build with
`npx vite build website --base /meshpeek/` and preview with
`npx vite preview website --base /meshpeek/`.

Choose GitHub Actions in Settings → Pages. The Pages workflow publishes
`website/dist` on relevant pushes to main or a manual run. After publishing
a release, update the version and installer links in `website/index.html`.

## Layout

- `src/lib/3d/` — binary model-response decoder, scene, controls, metrics, and legacy JavaScript adapters
- `src/lib/fs/` — lazy tree helpers + Tauri invoke wrappers
- `src/lib/stores/app.ts` — selection, mesh data, render mode, theme, status
- `src/components/` — Toolbar, LeftTree, Viewport, RightProps, StatusBar
- `src-tauri/src/commands/fs.rs` — `list_directory`, `read_model_bytes`, `get_file_info`
- `src-tauri/src/commands/model.rs` — background model loading, binary geometry responses, and 3MF plate sessions
- `src-tauri/src/model/` — Rust STL, OBJ, and 3MF parsers

The Tauri app parses models in Rust. Multi-plate 3MF projects show the first plate
while the remaining plates load in the background. The JavaScript adapters
remain available for their existing standalone tests and utilities.
