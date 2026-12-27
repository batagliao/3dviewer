/** One floating tooltip for all buttons, including those inside modal dialogs. */
export function toolbarTips(root: HTMLElement) {
  const tip = document.createElement("div");
  tip.className = "button-tip";
  tip.setAttribute("aria-hidden", "true");
  let current: HTMLButtonElement | null = null;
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
    hide();
    current = button;
    timer = window.setTimeout(() => {
      if (!button.isConnected || button.disabled || !button.getClientRects().length) return;
      const label = button.dataset.tip || button.getAttribute("aria-label");
      if (!label) return;
      tip.textContent = label;
      // A modal lives in the browser's top layer, above the rest of the app.
      (button.closest("dialog") ?? document.body).appendChild(tip);
      const rect = button.getBoundingClientRect();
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
    if (event.key !== "Escape") return;
    hide();
    const focused = document.activeElement;
    if (focused instanceof HTMLButtonElement && root.contains(focused)) focused.blur();
  }

  const controller = new AbortController();
  const options = { capture: true, signal: controller.signal };
  root.addEventListener("pointerenter", enter, options);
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
