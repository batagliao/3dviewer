import { get } from "svelte/store";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createHistory } from "./recentFolders";

beforeEach(() => {
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  });
});
afterEach(() => { vi.unstubAllGlobals(); });

it("persists favorites and restores chronological order after unpinning", () => {
  const history = createHistory();
  history.visit("/a");
  history.visit("/b");
  history.toggle("/a");
  const restored = createHistory();
  expect(get(restored)[0]).toEqual({ path: "/a", pinned: true });
  restored.toggle("/a");
  expect(get(restored)[0].path).toBe("/b");
  restored.remove("/b");
  expect(get(createHistory())).toHaveLength(1);
  restored.clear();
  expect(get(createHistory())).toEqual([]);
});

it("evicts the oldest unpinned folder and keeps ten entries", () => {
  const history = createHistory();
  history.visit("/favorite");
  history.toggle("/favorite");
  for (let i = 0; i < 12; i++) history.visit("/" + i);
  expect(get(history).map(item => item.path)).toEqual([
    "/favorite", "/11", "/10", "/9", "/8", "/7", "/6", "/5", "/4", "/3"
  ]);
});

it("moves a revisited Windows path to the top without duplicates", () => {
  const history = createHistory();
  history.visit("D:\\Models");
  history.visit("D:/other");
  history.visit("d:/models/");
  expect(get(history).map(item => item.path)).toEqual(["d:/models/", "D:/other"]);
});
