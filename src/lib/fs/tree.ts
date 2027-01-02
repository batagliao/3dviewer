import type { FileNode } from "../3d/types";

export const SUPPORTED_EXTS = new Set(["stl", "obj", "3mf", "step", "stp"]);

export function isSupportedFile(name: string): boolean {
  const dot = name.lastIndexOf(".");
  if (dot < 0) return false;
  return SUPPORTED_EXTS.has(name.slice(dot + 1).toLowerCase());
}

export function sortNodes(nodes: FileNode[]): FileNode[] {
  return [...nodes].sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

export function filterNodes(nodes: FileNode[]): FileNode[] {
  return nodes.filter((n) => n.isDir || isSupportedFile(n.name));
}

/** Insert lazily-loaded children into a tree, returns new tree. */
export function insertChildren(
  tree: FileNode[],
  dirPath: string,
  children: FileNode[]
): FileNode[] {
  return tree.map((n) => {
    if (n.path === dirPath) {
      return { ...n, children: sortNodes(filterNodes(children)), loaded: true, expanded: true };
    }
    if (n.children) return { ...n, children: insertChildren(n.children, dirPath, children) };
    return n;
  });
}

/** Flattened top-to-bottom list of rows the user can see (expanded dirs included). */
export function visibleNodes(tree: FileNode[]): FileNode[] {
  return tree.flatMap((n) => (n.isDir && n.expanded && n.children ? [n, ...visibleNodes(n.children)] : [n]));
}

/** Neighbour of path in flattened row order; null when there is none (or path is not visible). */
export function adjacentPath(tree: FileNode[], path: string | null, delta: 1 | -1): string | null {
  const rows = visibleNodes(tree);
  const i = rows.findIndex((n) => n.path === path);
  if (i < 0) return null;
  return rows[i + delta]?.path ?? null;
}

/** Containing folder of path; null for a root row or a path not in the tree. */
export function parentPath(tree: FileNode[], path: string | null): string | null {
  for (const n of tree) {
    if (n.path === path) return null;
    if (n.children) {
      if (n.children.some((c) => c.path === path)) return n.path;
      const deeper = parentPath(n.children, path);
      if (deeper) return deeper;
    }
  }
  return null;
}

/** First child of an expanded dir, else null. */
export function firstChildPath(tree: FileNode[], dirPath: string | null): string | null {
  for (const n of tree) {
    if (n.path === dirPath) return n.isDir && n.expanded ? n.children?.[0]?.path ?? null : null;
    const deeper = n.children ? firstChildPath(n.children, dirPath) : null;
    if (deeper) return deeper;
  }
  return null;
}

export function toggleExpanded(tree: FileNode[], dirPath: string): FileNode[] {
  return tree.map((n) => {
    if (n.path === dirPath) return { ...n, expanded: !n.expanded };
    if (n.children) return { ...n, children: toggleExpanded(n.children, dirPath) };
    return n;
  });
}

function normalize(text: string) {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

export function searchTree(tree: FileNode[], text: string, selected: string[] = [], root = ""): FileNode[] {
  if (!text.trim() && !selected.length) return tree;
  const formats = new Set<string>();
  const words: string[] = [];
  for (const term of normalize(text).split(/\s+/).filter(Boolean)) {
    const ext = term.replace(/^\./, "");
    if (SUPPORTED_EXTS.has(ext)) formats.add(ext);
    else words.push(term);
  }

  function visit(nodes: FileNode[], remaining: string[]): FileNode[] {
    return nodes.flatMap((node): FileNode[] => {
      const name = normalize(node.name);
      if (node.isDir) {
        const missing = remaining.filter(word => !name.includes(word));
        const children = visit(node.children ?? [], missing);
        return children.length ? [{ ...node, expanded: true, children }] : [];
      }
      const ext = name.slice(name.lastIndexOf(".") + 1);
      if (selected.length && !selected.includes(ext === "stp" ? "step" : ext)) return [];
      if (formats.size && !formats.has(ext)) return [];
      return remaining.every(word => name.includes(word)) ? [node] : [];
    });
  }
  return visit(tree, words.filter(word => !normalize(root).includes(word)));
}

export function collapseFolders(tree: FileNode[]): FileNode[] {
  return tree.map(node => node.isDir ? {
    ...node, expanded: false,
    children: node.children && collapseFolders(node.children)
  } : node);
}
