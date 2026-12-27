/** Shared tooltip for buttons and pointer-hovered tree rows. */
export function toolbarTips(root: HTMLElement) {
  const tip = document.createElement("div");
  tip.className = "button-tip";
  tip.setAttribute("aria-hidden", "true");
  let current: HTMLElement | null = null;
  let timer: number | undefined;

  function hide() {
    clearTimeout(timer);
    current = null;
    tip.remove();
  }

  function enter(event: Event) {
    const button = event.target;
    if (!(button instanceof HTMLButtonElement) || button.disabled) return;
    if (event.type === "focusin" && !button.matches(":focus-visible")) return;
    show(button);
  }

  // Scrolling with the keyboard can fire pointerenter under a stationary mouse.
  function hoverRow(event: PointerEvent) {
    if (!(event.target instanceof Element) || event.pointerType === "touch") return;
    const row = event.target.closest<HTMLElement>(".tree-row[data-tip]");
    if (row && row !== current) show(row);
  }

  function show(target: HTMLElement) {
    hide();
    current = target;
    timer = window.setTimeout(() => {
      if (!target.isConnected || target.matches(":disabled") || !target.getClientRects().length) return;
      const label = target.dataset.tip || target.getAttribute("aria-label");
      if (!label) return;
      tip.textContent = label;
      // A modal lives in the browser's top layer, above the rest of the app.
      (target.closest("dialog") ?? document.body).appendChild(tip);
      const rect = target.getBoundingClientRect();
      const x = rect.left + (rect.width - tip.offsetWidth) / 2;
      const above = rect.top - tip.offsetHeight - 10;
      tip.style.left = Math.max(6, Math.min(x, window.innerWidth - tip.offsetWidth - 6)) + "px";
      tip.style.top = (above >= 6 ? above : rect.bottom + 10) + "px";
    }, 300);
  }

  function leave(event: Event) {
    if (event.target === current) hide();
  }

  function dismiss(event: KeyboardEvent) {
    if (current?.classList.contains("tree-row")) hide();
    if (event.key !== "Escape") return;
    hide();
    const focused = document.activeElement;
    if (focused instanceof HTMLButtonElement && root.contains(focused)) focused.blur();
  }

  const controller = new AbortController();
  const options = { capture: true, signal: controller.signal };
  root.addEventListener("pointerenter", enter, options);
  root.addEventListener("pointermove", hoverRow, options);
  root.addEventListener("pointerleave", leave, options);
  root.addEventListener("focusin", enter, options);
  root.addEventListener("focusout", leave, options);
  root.addEventListener("click", hide, options);
  window.addEventListener("keydown", dismiss, options);
  window.addEventListener("resize", hide, options);
  window.addEventListener("scroll", hide, options);
  window.addEventListener("blur", hide, { signal: controller.signal });
  return { destroy() { controller.abort(); hide(); } };
}
