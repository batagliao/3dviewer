import { get } from "svelte/store";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fileTree, startup, rootPath } from "../stores/app";
import { setupPreferences } from "../ui/preferences";
import { listDirectory } from "./tauriFs";
import { folderWarning, setupLastFolder } from "./lastFolder";

vi.mock("./tauriFs", () => ({ listDirectory: vi.fn() }));
let stop: () => void;

beforeEach(() => {
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  });
});

afterEach(() => {
  stop?.();
  vi.unstubAllGlobals();
  rootPath.set("");
  fileTree.set([]);
  folderWarning.set("");
  startup.set({ mode: "last", folder: "" });
  vi.resetAllMocks();
});

it("migrates the disabled checkbox and persists the fixed path", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  localStorage.setItem("meshpeek.settings.v1", JSON.stringify({ reopenFolder: false }));
  stop = setupPreferences();
  expect(get(startup).mode).toBe("none");
  const fixed = { mode: "fixed", folder: "/models" } as const;
  startup.set(fixed);
  stop();
  startup.set({ mode: "last", folder: "" });
  stop = setupPreferences();
  expect(get(startup)).toEqual(fixed);
});

it("remembers the last opened folder across launches", async () => {
  stop = setupLastFolder();
  rootPath.set("/models");
  stop();
  rootPath.set("");
  const file = { path: "/models/a.obj", name: "a.obj", isDir: false };
  vi.mocked(listDirectory).mockResolvedValue([file]);
  stop = setupLastFolder();
  await vi.waitFor(() => expect(get(rootPath)).toBe("/models"));
  expect(get(fileTree)).toEqual([file]);
});

it("skips the saved folder when disabled", () => {
  localStorage.setItem("meshpeek.lastFolder", "/models");
  startup.set({ mode: "none", folder: "/fixed" });
  stop = setupLastFolder();
  expect(listDirectory).not.toHaveBeenCalled();
});

it("opens the fixed folder only on the next launch", async () => {
  stop = setupLastFolder();
  rootPath.set("/last");
  startup.set({ mode: "fixed", folder: "/fixed" });
  expect(get(rootPath)).toBe("/last");
  expect(listDirectory).not.toHaveBeenCalled();
  stop();
  rootPath.set("");
  vi.mocked(listDirectory).mockResolvedValue([]);
  stop = setupLastFolder();
  await vi.waitFor(() => expect(get(rootPath)).toBe("/fixed"));
});

it("warns without falling back when the fixed folder is missing", async () => {
  localStorage.setItem("meshpeek.lastFolder", "/last");
  startup.set({ mode: "fixed", folder: "/missing" });
  vi.mocked(listDirectory).mockRejectedValue(new Error());
  stop = setupLastFolder();
  await vi.waitFor(() => expect(get(folderWarning)).toContain("pasta fixa"));
  expect(get(rootPath)).toBe("");
  expect(listDirectory).toHaveBeenCalledTimes(1);
});

it("warns on failure until another folder opens", async () => {
  localStorage.setItem("meshpeek.lastFolder", "/missing");
  vi.mocked(listDirectory).mockRejectedValue(new Error());
  stop = setupLastFolder();
  await vi.waitFor(() => expect(get(folderWarning)).toBeTruthy());
  expect(get(rootPath)).toBe("");
  rootPath.set("/new");
  expect(get(folderWarning)).toBe("");
});

it("keeps a manual choice made while restoring", async () => {
  localStorage.setItem("meshpeek.lastFolder", "/slow");
  vi.mocked(listDirectory).mockResolvedValue([]);
  stop = setupLastFolder();
  rootPath.set("/new");
  await Promise.resolve();
  expect(get(rootPath)).toBe("/new");
});
