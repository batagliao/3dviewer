import { flushSync, mount, unmount } from "svelte";
import { get } from "svelte/store";
import { expect, it, vi } from "vitest";
import { fileTree, rootPath, selectedPath, filter } from "../lib/stores/app";
import { listDirectory } from "../lib/fs/tauriFs";
import Toolbar from "./Toolbar.svelte";

vi.mock("./FileIcon.svelte", () => ({ default: () => {} }));
vi.mock("./FolderIcon.svelte", () => ({ default: () => {} }));
vi.mock("../lib/fs/tauriFs", () => ({ listDirectory: vi.fn() }));

it("refreshes loaded directories and collapses without closing the displayed model", async () => {
  const dir = { name: "parts", path: "/a/parts", isDir: true };
  const file = { name: "part.stl", path: "/a/parts/part.stl", isDir: false };
  const extra = { name: "new.stl", path: "/a/parts/new.stl", isDir: false };
  rootPath.set("/a");
  fileTree.set([{ ...dir, loaded: true, expanded: true, children: [file] }]);
  selectedPath.set(file.path);
  filter.set("part");
  vi.mocked(listDirectory).mockResolvedValueOnce([dir]).mockResolvedValueOnce([file, extra]);
  const target = document.createElement("div");
  const resetFocus = vi.fn();
  const bar = mount(Toolbar, { target, props: { resetFocus } });
  try {
    flushSync();
    target.querySelector<HTMLButtonElement>('[aria-label="Atualizar lista"]')!.click();
    await vi.waitFor(() => expect(get(fileTree)[0].children).toEqual([extra, file]));
    expect(get(fileTree)[0].expanded).toBe(true);
    expect(get(filter)).toBe("part");
    target.querySelector<HTMLButtonElement>('[aria-label="Recolher pastas"]')!.click();
    expect(get(fileTree)[0].expanded).toBe(false);
    expect(get(fileTree)[0].children).toEqual([extra, file]);
    expect(get(selectedPath)).toBe(file.path);
    expect(get(filter)).toBe("");
    expect(resetFocus).toHaveBeenCalledOnce();
  } finally {
    await unmount(bar);
    rootPath.set("");
    fileTree.set([]);
    selectedPath.set(null);
    filter.set("");
  }
});
