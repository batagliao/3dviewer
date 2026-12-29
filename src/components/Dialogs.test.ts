import { flushSync, mount, unmount } from "svelte";
import { expect, it, vi } from "vitest";
import { language } from "../lib/i18n";
import { get } from "svelte/store";
import { modal, placement, theme } from "../lib/stores/app";
import { setupPreferences } from "../lib/ui/preferences";
import Dialogs from "./Dialogs.svelte";

it("changes themes and preserves format choices when auto-orientation is off", async () => {
  const target = document.createElement("div");
  document.body.append(target);
  const originalTheme = get(theme);
  const originalPlacement = { ...get(placement) };
  const dialogs = mount(Dialogs, { target });
  try {
    target.querySelector("dialog")!.showModal = vi.fn();
    modal.set("settings");
    flushSync();
    target.querySelector<HTMLInputElement>('input[value="light"]')!.click();
    flushSync();
    expect(get(theme)).toBe("light");
    const formats = target.querySelectorAll<HTMLInputElement>(".formats input");
    formats[2].click();
    flushSync();
    expect(get(placement)["3mf"]).toBe(true);
    const automatic = target.querySelector<HTMLInputElement>("label:has(+ .formats) input")!;
    automatic.click();
    flushSync();
    expect([...formats].every(input => input.disabled)).toBe(true);
    automatic.click();
    flushSync();
    expect(formats[2].checked).toBe(true);
    expect(formats[2].disabled).toBe(false);
  } finally {
    modal.set(null);
    theme.set(originalTheme);
    placement.set(originalPlacement);
    await unmount(dialogs);
    target.remove();
  }
});

it("defaults to English, remembers Portuguese and follows system changes on request", async () => {
  let saved = "{}";
  const system = vi.spyOn(navigator, "language", "get").mockReturnValue("pt-BR");
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("localStorage", {
    getItem: () => saved,
    setItem: (_key: string, value: string) => { saved = value; },
  });
  const target = document.createElement("div");
  let stop = setupPreferences();
  const dialogs = mount(Dialogs, { target });
  try {
    target.querySelector("dialog")!.showModal = vi.fn();
    modal.set("settings");
    flushSync();
    const select = target.querySelector("select")!;
    const choose = (value: string) => {
      select.value = value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
      flushSync();
    };
    expect(select.value).toBe("en-US");
    expect(target.querySelector("h2")?.textContent).toBe("Preferences");
    choose("pt-BR");
    expect(target.querySelector("h2")?.textContent).toBe("Preferências");
    stop();
    language.set("en-US");
    stop = setupPreferences();
    flushSync();
    expect(select.value).toBe("pt-BR");
    choose("system");
    expect(document.documentElement.lang).toBe("pt-BR");
    system.mockReturnValue("fr-FR");
    window.dispatchEvent(new Event("languagechange"));
    flushSync();
    expect(target.querySelector("h2")?.textContent).toBe("Preferences");
    expect(JSON.parse(saved).language).toBe("system");
  } finally {
    stop();
    modal.set(null);
    language.set("en-US");
    await unmount(dialogs);
    system.mockRestore();
    vi.unstubAllGlobals();
  }
});
