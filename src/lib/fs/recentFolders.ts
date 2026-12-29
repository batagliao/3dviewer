import { derived, writable } from "svelte/store";

type Entry = { path: string; pinned: boolean };

const limit = 10;

function identity(path: string) {
  return /^(?:[a-z]:[\\/]|\\\\)/i.test(path)
    ? path.split("/").join("\\").toLowerCase().replace(/\\+$/, "")
    : path;
}

function limited(entries: Entry[]) {
  // Keep chronological order even when a favorite is later unpinned.
  let slots = Math.max(0, limit - entries.filter(item => item.pinned).length);
  return entries.filter(item => item.pinned || slots-- > 0).slice(0, limit);
}

export function createHistory(key = "lightqube.recentFolders") {
  let initial: Entry[] = [];
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (Array.isArray(saved)) {
      const seen = new Set<string>();
      for (const item of saved) {
        if (typeof item?.path !== "string" || !item.path || seen.has(identity(item.path))) continue;
        seen.add(identity(item.path));
        initial.push({ path: item.path, pinned: item.pinned === true });
      }
    }
  } catch { /* Storage unavailable or invalid. */ }

  const history = writable(limited(initial));
  const { subscribe } = derived(history, items =>
    [...items].sort((a, b) => Number(b.pinned) - Number(a.pinned)));
  function change(transform: (items: Entry[]) => Entry[]) {
    history.update(items => {
      const next = limited(transform(items));
      try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* Session only. */ }
      return next;
    });
  }

  return {
    subscribe,
    visit(path: string) {
      change(items => {
        const old = items.find(item => identity(item.path) === identity(path));
        return [{ path, pinned: old?.pinned ?? false }, ...items.filter(item => item !== old)];
      });
    },
    toggle(path: string) {
      change(items => items.map(item => item.path === path ? { path, pinned: !item.pinned } : item));
    },
    remove(path: string) { change(items => items.filter(item => item.path !== path)); },
    clear() { change(() => []); },
  };
}

export const recentFolders = createHistory();
export const recentFiles = createHistory("lightqube.recentFiles");
