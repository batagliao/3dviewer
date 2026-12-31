import { get } from "svelte/store";
import { expect, it, vi } from "vitest";
import { defaultAxes, defaultGrid, showAxes, showGrid } from "../stores/app";
import { materialColor, orthographic, recursiveSearch, setupPreferences } from "./preferences";

it("applies preferences immediately but discards viewport changes on restart", () => {
  let saved = JSON.stringify({ grid: false, axes: true });
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("localStorage", {
    getItem: () => saved,
    setItem: (_key: string, value: string) => { saved = value; },
  });
  let stop = setupPreferences();
  try {
    expect([get(showGrid), get(showAxes)]).toEqual([false, true]);
    showGrid.set(true);
    showAxes.set(false);
    expect([get(defaultGrid), get(defaultAxes)]).toEqual([false, true]);
    expect(JSON.parse(saved)).toMatchObject({ grid: false, axes: true });

    expect(get(recursiveSearch)).toBe(false);
    materialColor.set("#123abc");
    recursiveSearch.set(true);
    orthographic.set(true);
    stop();
    materialColor.set(null);
    recursiveSearch.set(false);
    orthographic.set(false);
    stop = setupPreferences();
    expect(get(orthographic)).toBe(true);
    orthographic.set(false);
    expect(JSON.parse(saved).orthographic).toBe(false);
    expect(get(materialColor)).toBe("#123abc");
    materialColor.set(null);
    expect(JSON.parse(saved).materialColor).toBeNull();
    expect(get(recursiveSearch)).toBe(true);
    expect([get(showGrid), get(showAxes)]).toEqual([false, true]);

    showAxes.set(false);
    defaultGrid.set(true);
    expect([get(showGrid), get(showAxes)]).toEqual([true, false]);
    expect(JSON.parse(saved)).toMatchObject({ grid: true, axes: true });
    showAxes.set(true);
    defaultAxes.set(false);
    expect(get(showAxes)).toBe(false);
    expect(JSON.parse(saved)).toMatchObject({ grid: true, axes: false });
  } finally {
    stop();
    vi.unstubAllGlobals();
  }
});
