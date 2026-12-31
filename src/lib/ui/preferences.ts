import { language, locale } from "../i18n";
import { derived, writable } from "svelte/store";
import { showGrid, showAxes, darkMode, startup, theme, rotationStep, keepAngle, defaultGrid, defaultAxes, placement } from "../stores/app";

export const materialColor = writable<string | null>(null);
export const orthographic = writable(false);
export const recursiveSearch = writable(false);
const key = "lightqube.settings.v1";
export const steps = [15, 30, 45, 90];

export function setupPreferences() {
  language.set("en-US");
  try {
    const values = JSON.parse(localStorage.getItem(key) ?? "{}");
    if (["system", "en-US", "pt-BR"].includes(values.language)) language.set(values.language);
    if (["dark", "light", "system"].includes(values.theme)) theme.set(values.theme);
    materialColor.set(typeof values.materialColor === "string" && /^#[0-9a-f]{6}$/i.test(values.materialColor) ? values.materialColor : null);
    recursiveSearch.set(values.recursiveSearch === true);
    orthographic.set(values.orthographic === true);
    const saved = values.startup;
    if (["last", "fixed", "none"].includes(saved?.mode) && typeof saved.folder === "string") {
      startup.set({ mode: saved.mode, folder: saved.folder });
    } else if (values.reopenFolder === false) {
      startup.set({ mode: "none", folder: "" });
    }
    if (steps.includes(values.step)) rotationStep.set(values.step);
    if (typeof values.keep === "boolean") keepAngle.set(values.keep);
    if (typeof values.grid === "boolean") defaultGrid.set(values.grid);
    if (typeof values.axes === "boolean") defaultAxes.set(values.axes);
    placement.update(current => {
      const next = { ...current };
      for (const key of Object.keys(next) as (keyof typeof next)[]) {
        if (typeof values.placement?.[key] === "boolean") next[key] = values.placement[key];
      }
      return next;
    });
  } catch { /* Unavailable storage or invalid settings: keep defaults. */ }

  const stopLocale = locale.subscribe(value => document.documentElement.lang = value);
  const stopGrid = defaultGrid.subscribe(showGrid.set);
  const stopAxes = defaultAxes.subscribe(showAxes.set);
  const system = window.matchMedia("(prefers-color-scheme: dark)");
  const settings = derived([theme, rotationStep, keepAngle, defaultGrid, defaultAxes, placement, startup, language, recursiveSearch, materialColor, orthographic],
    ([theme, step, keep, grid, axes, placement, startup, language, recursiveSearch, materialColor, orthographic]) => ({ theme, step, keep, grid, axes, placement, startup, language, recursiveSearch, materialColor, orthographic }));
  const stop = settings.subscribe(values => {
    darkMode.set(values.theme === "system" ? system.matches : values.theme === "dark");
    try { localStorage.setItem(key, JSON.stringify(values)); } catch { /* Session only. */ }
  });
  const follow = theme.subscribe(value => {
    system.onchange = value === "system" ? () => darkMode.set(system.matches) : null;
  });
  return () => { stopLocale(); stopGrid(); stopAxes(); stop(); follow(); system.onchange = null; };
}

export function canUseShortcut(event: KeyboardEvent) {
  const target = event.target;
  return !event.defaultPrevented && !event.altKey && !event.ctrlKey && !event.metaKey &&
    !document.querySelector("dialog[open], .recent") &&
    !(target instanceof HTMLElement && (target.matches("input,select,textarea") || target.isContentEditable));
}

export function basename(path: string) {
  return path.split(/[\\/]/).pop() || path;
}
