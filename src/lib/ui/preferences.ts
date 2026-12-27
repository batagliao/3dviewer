import { derived } from "svelte/store";
import { darkMode, theme, rotationStep, keepAngle, showGrid, showAxes, placement } from "../stores/app";

const key = "3dviewer.settings.v1";
export const steps = [15, 30, 45, 90];

export function setupPreferences() {
  try {
    const values = JSON.parse(localStorage.getItem(key) ?? "{}");
    if (["dark", "light", "system"].includes(values.theme)) theme.set(values.theme);
    if (steps.includes(values.step)) rotationStep.set(values.step);
    if (typeof values.keep === "boolean") keepAngle.set(values.keep);
    if (typeof values.grid === "boolean") showGrid.set(values.grid);
    if (typeof values.axes === "boolean") showAxes.set(values.axes);
    placement.update(current => {
      const next = { ...current };
      for (const key of Object.keys(next) as (keyof typeof next)[]) {
        if (typeof values.placement?.[key] === "boolean") next[key] = values.placement[key];
      }
      return next;
    });
  } catch { /* Unavailable storage or invalid settings: keep defaults. */ }

  const system = window.matchMedia("(prefers-color-scheme: dark)");
  const settings = derived([theme, rotationStep, keepAngle, showGrid, showAxes, placement],
    ([theme, step, keep, grid, axes, placement]) => ({ theme, step, keep, grid, axes, placement }));
  const stop = settings.subscribe(values => {
    darkMode.set(values.theme === "system" ? system.matches : values.theme === "dark");
    try { localStorage.setItem(key, JSON.stringify(values)); } catch { /* Session only. */ }
  });
  const follow = theme.subscribe(value => {
    system.onchange = value === "system" ? () => darkMode.set(system.matches) : null;
  });
  return () => { stop(); follow(); system.onchange = null; };
}

export function canUseShortcut(event: KeyboardEvent) {
  const target = event.target;
  return !event.defaultPrevented && !event.altKey && !event.ctrlKey && !event.metaKey &&
    !document.querySelector("dialog[open]") &&
    !(target instanceof HTMLElement && (target.matches("input,select,textarea") || target.isContentEditable));
}

export function basename(path: string) {
  return path.split(/[\\/]/).pop() || path;
}
