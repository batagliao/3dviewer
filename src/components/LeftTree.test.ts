import { flushSync, mount, unmount } from "svelte";
import { get } from "svelte/store";
import { afterEach, expect, it, vi } from "vitest";
import * as fs from "../lib/fs/tauriFs";
import { fileTree, rootPath, selectedPath } from "../lib/stores/app";
import LeftTree from "./LeftTree.svelte";

vi.mock("./FileIcon.svelte", () => ({ default: () => {} }));
vi.mock("./FolderIcon.svelte", () => ({ default: () => {} }));

afterEach(() => {
  fileTree.set([]);
  selectedPath.set(null);
  vi.unstubAllGlobals();
});

it.each([
  ["ArrowUp", "/b.stl"],
  ["w", "/b.stl"],
  ["ArrowDown", "/d.stl"],
  ["s", "/d.stl"],
])("moves one row for %s with and without a focused tree row", async (key, expectedPath) => {
  // jsdom does not provide CSS.escape or scrollIntoView.
  vi.stubGlobal("CSS", { escape: (value: string) => value });
  fileTree.set(["a.stl", "b.stl", "c.stl", "d.stl", "e.stl"].map((name) => ({
    name, path: `/${name}`, isDir: false,
  })));
  selectedPath.set("/c.stl");
  const target = document.body.appendChild(document.createElement("div"));
  const tree = mount(LeftTree, { target });

  try {
    flushSync();
    const rows = Array.from(target.querySelectorAll<HTMLElement>('[role="treeitem"]'));
    for (const row of rows) row.scrollIntoView = vi.fn();

    const middleRow = rows[2];
    middleRow.focus();
    middleRow.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    expect(get(selectedPath)).toBe(expectedPath);

    middleRow.blur();
    selectedPath.set("/c.stl");
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    expect(get(selectedPath)).toBe(expectedPath);
  } finally {
    await unmount(tree);
    target.remove();
  }
});

it("keeps the model open while moving through folders", async () => {
  vi.stubGlobal("CSS", { escape: (value: string) => value });
  fileTree.set([
    { name: "folder", path: "/folder", isDir: true, loaded: true, expanded: false,
      children: [{ name: "inside.stl", path: "/folder/inside.stl", isDir: false }] },
    { name: "a.stl", path: "/a.stl", isDir: false },
  ]);
  selectedPath.set("/a.stl");
  const target = document.body.appendChild(document.createElement("div"));
  const tree = mount(LeftTree, { target });
  const press = (key: string) => {
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    flushSync();
  };
  try {
    flushSync();
    press("ArrowUp");
    expect(get(selectedPath)).toBe("/a.stl");
    press("ArrowRight");
    expect(get(selectedPath)).toBe("/a.stl");
    press("ArrowRight");
    expect(get(selectedPath)).toBe("/folder/inside.stl");
    press("ArrowLeft");
    expect(get(selectedPath)).toBe("/folder/inside.stl");
  } finally {
    await unmount(tree);
    target.remove();
  }
});

it("discards late results when switching back to loaded folders", async () => {
  vi.useFakeTimers();
  let finish!: () => void;
  const scan = vi.spyOn(fs, "scanFolders").mockImplementation(() => new Promise(resolve => {
    finish = () => resolve([{ name: "late.stl", path: "/models/late.stl", isDir: false }]);
  }));
  rootPath.set("/models");
  const target = document.body.appendChild(document.createElement("div"));
  const tree = mount(LeftTree, { target });
  try {
    flushSync();
    const checkbox = target.querySelector<HTMLInputElement>(".recursive input")!;
    expect(checkbox.checked).toBe(false);
    target.querySelector<HTMLButtonElement>(".formats button:nth-child(2)")!.click();
    checkbox.click();
    flushSync();
    await vi.advanceTimersByTimeAsync(300);
    expect(scan).toHaveBeenCalledOnce();
    expect(target.querySelector(".result-count")?.textContent).toContain("Loading");
    checkbox.click();
    flushSync();
    expect(scan.mock.calls[0][1].aborted).toBe(true);
    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(target.textContent).not.toContain("late.stl");
    expect(target.querySelector(".result-count")?.textContent).toContain("No results");
  } finally {
    await unmount(tree);
    target.remove();
    rootPath.set("");
    scan.mockRestore();
    vi.useRealTimers();
  }
});

it.each(["search", "tree"])("clears text and extensions with Escape from the %s", async (from) => {
  fileTree.set([{ name: "part.stl", path: "/part.stl", isDir: false }]);
  const target = document.body.appendChild(document.createElement("div"));
  const tree = mount(LeftTree, { target });
  try {
    flushSync();
    const input = target.querySelector<HTMLInputElement>('input[type="search"]')!;
    target.querySelector<HTMLButtonElement>(".formats button:nth-child(2)")!.click();
    input.value = "part";
    input.dispatchEvent(new Event("input"));
    flushSync();
    const source = from === "search" ? input : target.querySelector<HTMLElement>(".tree-row")!;
    source.focus();
    source.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    flushSync();
    expect(input.value).toBe("");
    expect(target.querySelector(".search-summary")).toBeNull();
    expect(document.activeElement).toBe(input);
  } finally {
    await unmount(tree);
    target.remove();
  }
});

it("counts matching files without counting parent folders", async () => {
  fileTree.set([{ name: "Models", path: "/models", isDir: true,
    children: ["a.stl", "b.obj"].map(name => ({ name, path: "/models/" + name, isDir: false }))
  }]);
  const target = document.body.appendChild(document.createElement("div"));
  const tree = mount(LeftTree, { target });
  const count = () => target.querySelector(".result-count")?.textContent?.trim();
  try {
    flushSync();
    const [all, stl, obj] = target.querySelectorAll<HTMLButtonElement>(".formats button");
    expect(count()).toBeUndefined();
    stl.click();
    flushSync();
    expect(count()).toBe("1 result");
    obj.click();
    flushSync();
    expect(count()).toBe("2 results");
    const input = target.querySelector<HTMLInputElement>('input[type="search"]')!;
    input.value = "missing";
    input.dispatchEvent(new Event("input"));
    flushSync();
    expect(count()).toBe("No results.");
    target.querySelector<HTMLButtonElement>(".search-summary button")!.click();
    flushSync();
    expect(input.value).toBe("");
    expect(document.activeElement).toBe(input);
    expect(all.getAttribute("aria-pressed")).toBe("true");
    expect(count()).toBeUndefined();
  } finally {
    await unmount(tree);
    target.remove();
  }
});
