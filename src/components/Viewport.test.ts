import { flushSync, mount, unmount } from "svelte";
import { get } from "svelte/store";
import { toolbarTips } from "../lib/ui/toolbarTips";
import { Mesh, PerspectiveCamera } from "three";
import { expect, it, vi } from "vitest";
import { activeMesh, filter } from "../lib/stores/app";
import LeftTree from "./LeftTree.svelte";
import Viewport from "./Viewport.svelte";

vi.mock("../lib/3d/scene", () => ({
  createScene: () => ({
    camera: new PerspectiveCamera(), mesh: new Mesh(), setModel() {},
    setRenderMode() {}, setHelpers() {}, setTheme() {}, dispose() {}
  })
}));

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
    const button = target.querySelector<HTMLButtonElement>('button[aria-label="Selecionar face"]')!;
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
    const details = target.querySelector<HTMLButtonElement>('button[aria-label="Detalhes"]')!;
    expect(details.title).toBe("");
    vi.useFakeTimers();
    vi.spyOn(details, "getClientRects").mockReturnValue([new DOMRect()] as unknown as DOMRectList);
    details.focus();
    details.dispatchEvent(new Event("pointerenter"));
    vi.advanceTimersByTime(300);
    expect(document.querySelectorAll(".button-tip")).toHaveLength(1);
    expect(document.querySelector(".button-tip")?.textContent).toBe("Detalhes (I)");
  } finally {
    vi.useRealTimers();
    tips.destroy();
    await unmount(viewport);
    await unmount(tree);
    target.remove();
    filter.set("");
  }
});
