import { writable } from "svelte/store";
import type { MeshData, RenderMode, StatusState, FileNode } from "../3d/types";
import { DEFAULT_PANEL_WIDTH, type PanelWidths } from "../ui/resize";

export const selectedPath = writable<string | null>(null);
export const meshData = writable<MeshData | null>(null);
export const fileSize = writable<number>(0);
export const renderMode = writable<RenderMode>("solid");
/** 0 = single model (no plates), otherwise 1-based index into meshData.plates */
export const plateIndex = writable<number>(0);
export const showGrid = writable(true);
export const showAxes = writable(false);
export const darkMode = writable(true);
export const status = writable<{ state: StatusState; message: string }>({
  state: "empty",
  message: "No file loaded"
});
export const fileTree = writable<FileNode[]>([]);
export const rootPath = writable<string>("");
/** Pixel widths of the resizable left/right side panels. */
export const panelWidths = writable<PanelWidths>({
  left: DEFAULT_PANEL_WIDTH,
  right: 0
});

export const filter = writable("");
export const detailsOpen = writable(false);
export const modal = writable<"help" | "settings" | null>(null);
export const theme = writable<"dark" | "light" | "system">("dark");
export const rotationStep = writable(30);
export const keepAngle = writable(true);
export const placement = writable({ automatic: true, stl: true, obj: true, "3mf": false, bed: true });
export const activeMesh = writable<MeshData | null>(null);
export const memory = writable({ geometry: 0, cache: 0, budget: 0 });
