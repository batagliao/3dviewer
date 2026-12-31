import { flushSync, mount, unmount } from "svelte";
import { get } from "svelte/store";
import { toolbarTips } from "../lib/ui/toolbarTips";
import { Mesh, PerspectiveCamera } from "three";
import { expect, it, vi } from "vitest";
import { activeMesh, filter, showAxes, showGrid } from "../lib/stores/app";
import LeftTree from "./LeftTree.svelte";
import MaterialColor from "./MaterialColor.svelte";
import { materialColor, orthographic } from "../lib/ui/preferences";
import Viewport from "./Viewport.svelte";

vi.mock("../lib/3d/scene", () => ({
  createScene: () => ({
    camera: new PerspectiveCamera(), mesh: new Mesh(), renderer: { render() {} },
    setModel(geometry: Mesh["geometry"] | null) { if (geometry) this.mesh.geometry = geometry; },
    setMaterialColor() {}, setRenderMode() {}, setHelpers() {}, setTheme() {}, dispose() {}
  })
}));

it("applies a swatch, custom color and reset", async () => {
  const target = document.body.appendChild(document.createElement("div"));
  const picker = mount(MaterialColor, { target });
  try {
    flushSync();
    target.querySelector("button")!.click();
    flushSync();
    target.querySelector<HTMLButtonElement>('[aria-label="#408de8"]')!.click();
    expect(get(materialColor)).toBe("#408de8");
    flushSync();
    const input = target.querySelector("input")!;
    input.value = "#123456";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(get(materialColor)).toBe("#123456");
    target.querySelector<HTMLButtonElement>(".reset")!.click();
    expect(get(materialColor)).toBeNull();
  } finally {
    materialColor.set(null);
    await unmount(picker);
    target.remove();
  }
});

it("toggles projection once per P press and shares state with the button", async () => {
  const target = document.createElement("div");
  const viewport = mount(Viewport, { target });
  const previous = get(activeMesh);
  try {
    flushSync();
    activeMesh.set({ positions: new Float32Array(9), triangleCount: 1, vertexCount: 3,
      hasUvs: false, sourceFormat: "stl", bboxMin: [0,0,0], bboxMax: [1,1,1] });
    flushSync();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "p" }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "p", repeat: true }));
    flushSync();
    const button = target.querySelector<HTMLButtonElement>('[aria-label="Orthographic projection"]')!;
    expect(button.getAttribute("aria-pressed")).toBe("true");
    button.click();
    expect(get(orthographic)).toBe(false);
  } finally {
    await unmount(viewport);
    activeMesh.set(previous);
    orthographic.set(false);
  }
});

it("toggles axes independently of the grid during the session", async () => {
  const target = document.createElement("div");
  const viewport = mount(Viewport, { target });
  const axes = get(showAxes);
  const grid = get(showGrid);
  try {
    flushSync();
    activeMesh.set({ positions: new Float32Array(9), triangleCount: 1, vertexCount: 3,
      hasUvs: false, sourceFormat: "stl", bboxMin: [0,0,0], bboxMax: [1,1,1] });
    flushSync();
    const button = target.querySelector<HTMLButtonElement>('[aria-label="Axes"]')!;
    button.click();
    flushSync();
    expect(get(showAxes)).toBe(!axes);
    expect(get(showGrid)).toBe(grid);
    expect(button.getAttribute("aria-pressed")).toBe(String(!axes));
    showAxes.set(axes);
    flushSync();
    expect(button.getAttribute("aria-pressed")).toBe(String(axes));
  } finally {
    showAxes.set(axes);
    await unmount(viewport);
  }
});

it("cancels face selection before Escape clears the tree filter", async () => {
  const target = document.body.appendChild(document.createElement("div"));
  const tips = toolbarTips(target);
  const tree = mount(LeftTree, { target });
  const viewport = mount(Viewport, { target });
  try {
    flushSync();
    filter.set("part");
    activeMesh.set({ positions: new Float32Array(9), triangleCount: 1, vertexCount: 3,
      hasUvs: false, sourceFormat: "stl", bboxMin: [0,0,0], bboxMax: [1,1,1] });
    flushSync();
    const button = target.querySelector<HTMLButtonElement>('button[aria-label="Select face"]')!;
    button.focus();
    button.click();
    flushSync();
    expect(button.getAttribute("aria-pressed")).toBe("true");
    const escape = () => {
      button.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      flushSync();
    };
    escape();
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(document.activeElement).not.toBe(button);
    expect(get(filter)).toBe("part");
    escape();
    expect(get(filter)).toBe("");
    const details = target.querySelector<HTMLButtonElement>('button[aria-label="Details"]')!;
    expect(details.title).toBe("");
    vi.useFakeTimers();
    vi.spyOn(details, "getClientRects").mockReturnValue([new DOMRect()] as unknown as DOMRectList);
    details.focus();
    details.dispatchEvent(new Event("pointerenter"));
    vi.advanceTimersByTime(300);
    expect(document.querySelectorAll(".button-tip")).toHaveLength(1);
    expect(document.querySelector(".button-tip")?.textContent).toBe("Details (I)");
  } finally {
    vi.useRealTimers();
    tips.destroy();
    await unmount(viewport);
    await unmount(tree);
    target.remove();
    filter.set("");
  }
});

it("records only successful explicit opens and keeps the current folder", async () => {
  const { openExplicitFile, selectedPath, rootPath, status, placement } = await import("../lib/stores/app");
  const { recentFiles, recentFolders } = await import("../lib/fs/recentFolders");
  const loader = await import("../lib/3d/nativeLoader");
  const previous = get(placement);
  placement.set({ ...previous, automatic: false });
  const load = vi.spyOn(loader, "beginNativeModel").mockResolvedValue({
    fileSize: 84, plates: [],
    mesh: { positions: new Float32Array([0,0,0, 1,0,0, 0,1,0]), triangleCount: 1, vertexCount: 3,
      hasUvs: false, sourceFormat: "stl", bboxMin: [0,0,0], bboxMax: [1,1,0] }
  });
  const close = vi.spyOn(loader, "closeNativeModel").mockResolvedValue(undefined);
  const target = document.body.appendChild(document.createElement("div"));
  const tree = mount(LeftTree, { target });
  const viewport = mount(Viewport, { target });
  try {
    flushSync();
    rootPath.set("/current");
    selectedPath.set("/current/a.stl");
    await vi.waitFor(() => expect(get(status).state, get(status).message).toBe("ready"));
    expect(get(recentFiles)).toEqual([]);
    openExplicitFile("/current/a.stl");
    await vi.waitFor(() => expect(get(recentFiles)).toHaveLength(1));
    load.mockRejectedValue(new Error("Missing"));
    openExplicitFile("/missing.stl");
    await vi.waitFor(() => expect(get(status).state).toBe("error"));
    expect(get(recentFiles)).toHaveLength(1);
    target.querySelector<HTMLButtonElement>('[aria-label="Recent files"]')!.click();
    flushSync();
    target.querySelector<HTMLButtonElement>('.recent .path')!.click();
    await vi.waitFor(() => expect(get(status).state).toBe("error"));
    expect(get(selectedPath)).toBe("/current/a.stl");
    expect(get(recentFiles)[0].path).toBe("/current/a.stl");
    expect(get(rootPath)).toBe("/current");
    expect(get(recentFolders)).toEqual([]);
  } finally {
    selectedPath.set(null);
    rootPath.set("");
    recentFiles.clear();
    await unmount(viewport);
    await unmount(tree);
    target.remove();
    placement.set(previous);
    load.mockRestore();
    close.mockRestore();
  }
});
