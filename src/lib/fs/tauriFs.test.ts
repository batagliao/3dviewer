import { afterEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  invoke.mockReset();
});

describe("readModelBytes", () => {
  it("wraps the binary response without copying it", async () => {
    vi.stubGlobal("__TAURI_INTERNALS__", {});
    const buffer = new Uint8Array([0, 127, 255]).buffer;
    invoke.mockResolvedValue(buffer);
    const { readModelBytes } = await import("./tauriFs");
    const bytes = await readModelBytes("model.stl");
    expect(invoke).toHaveBeenCalledWith("read_model_bytes", { path: "model.stl" });
    expect(bytes.buffer).toBe(buffer);
    expect(Array.from(bytes)).toEqual([0, 127, 255]);
  });

  it("retains the browser development guard", async () => {
    const { readModelBytes } = await import("./tauriFs");
    await expect(readModelBytes("model.stl")).rejects.toThrow("Tauri runtime required");
    expect(invoke).not.toHaveBeenCalled();
  });
});
