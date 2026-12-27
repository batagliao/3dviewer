import { expect, it, vi } from "vitest";
import { toolbarTips } from "./toolbarTips";

it("shows tree tips only on pointer movement and hides them on navigation", () => {
  vi.useFakeTimers();
  const root = document.body.appendChild(document.createElement("div"));
  const tips = toolbarTips(root);
  try {
    const row = root.appendChild(document.createElement("div"));
    row.className = "tree-row";
    row.dataset.tip = "part.stl";
    row.tabIndex = 0;
    vi.spyOn(row, "getClientRects").mockReturnValue([new DOMRect()] as unknown as DOMRectList);
    row.focus();
    row.dispatchEvent(new Event("pointerenter"));
    vi.advanceTimersByTime(300);
    expect(document.querySelector(".button-tip")).toBeNull();
    row.dispatchEvent(new Event("pointermove"));
    vi.advanceTimersByTime(300);
    expect(document.querySelector(".button-tip")?.textContent).toBe("part.stl");
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown" }));
    expect(document.querySelector(".button-tip")).toBeNull();
  } finally {
    tips.destroy();
    root.remove();
    vi.useRealTimers();
  }
});

it("shares tips across buttons and dismisses them on Escape and click", () => {
  vi.useFakeTimers();
  const root = document.body.appendChild(document.createElement("div"));
  const tips = toolbarTips(root);
  try {
    const button = root.appendChild(document.createElement("button"));
    button.setAttribute("aria-label", "Preferências");
    vi.spyOn(button, "getClientRects").mockReturnValue([new DOMRect()] as unknown as DOMRectList);
    const hover = () => {
      button.dispatchEvent(new Event("pointerenter"));
      vi.advanceTimersByTime(300);
    };
    hover();
    expect(document.querySelector(".button-tip")?.textContent).toBe("Preferências");
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(document.querySelector(".button-tip")).toBeNull();
    button.dataset.tip = "Vista inicial (Home)";
    hover();
    expect(document.querySelector(".button-tip")?.textContent).toBe("Vista inicial (Home)");
    button.click();
    expect(document.querySelector(".button-tip")).toBeNull();
  } finally {
    tips.destroy();
    root.remove();
    vi.useRealTimers();
  }
});
