import { flushSync, mount, unmount } from "svelte";
import { get } from "svelte/store";
import { afterEach, expect, it, vi } from "vitest";
import { fileTree, selectedPath } from "../lib/stores/app";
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
