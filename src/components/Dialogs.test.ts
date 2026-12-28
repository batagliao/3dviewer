import { flushSync, mount, unmount } from "svelte";
import { expect, it, vi } from "vitest";
import { language } from "../lib/i18n";
import { modal } from "../lib/stores/app";
import { setupPreferences } from "../lib/ui/preferences";
import Dialogs from "./Dialogs.svelte";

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
