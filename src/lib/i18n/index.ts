import { derived, readable, writable } from "svelte/store";
import english from "./en-US.json";
import portuguese from "./pt-BR.json";

export type Language = "en-US" | "pt-BR" | "system";
export const language = writable<Language>("en-US");

const systemLanguage = readable("", set => {
  const update = () => set(navigator.language);
  update();
  window.addEventListener("languagechange", update);
  return () => window.removeEventListener("languagechange", update);
});

export const locale = derived([language, systemLanguage], ([choice, system]) =>
  choice === "system" ? (/^pt(-|$)/i.test(system) ? "pt-BR" : "en-US") : choice
);

export const t = derived(locale, (value): typeof english =>
  value === "pt-BR" ? portuguese : english
);
