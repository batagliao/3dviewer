import { flushSync, mount, unmount } from "svelte";
import { get } from "svelte/store";
import { expect, it } from "vitest";
import { modal } from "../lib/stores/app";
import StatusBar from "./StatusBar.svelte";

it.each([1, 0])("keeps the Preferences trigger focused only for keyboard clicks (detail %i)", async detail => {
  const target = document.body.appendChild(document.createElement("div"));
  const bar = mount(StatusBar, { target });
  try {
    flushSync();
    const button = target.querySelector<HTMLButtonElement>(".settings")!;
    button.focus();
    button.dispatchEvent(new MouseEvent("click", { bubbles: true, detail }));
    expect(get(modal)).toBe("settings");
    expect(document.activeElement === button).toBe(detail === 0);
  } finally {
    modal.set(null);
    await unmount(bar);
    target.remove();
  }
});
