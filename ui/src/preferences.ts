import { useEffect, useState, useSyncExternalStore } from "react";
import { type Language, type LanguageChoice, readLanguage } from "./i18n";

export type Theme = "system" | "dark" | "light";

/** Where a conversation is read: beside the list, under it, or in its place. */
export type Pane = "right" | "bottom" | "hidden";

/** Whether the window is dark now, whatever decided it (the setting or Windows). */
export const useDark = () =>
  useSyncExternalStore(
    (changed) => {
      const observer = new MutationObserver(changed);
      observer.observe(document.documentElement, { attributeFilter: ["data-theme"] });
      return () => observer.disconnect();
    },
    () => document.documentElement.dataset.theme === "dark",
  );

// How this window looks, nothing about the mail: it can live in the webview's storage.
export function useAppearance() {
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem("theme");
    return saved === "system" || saved === "light" ? saved : "dark";
  });
  const [pane, setPane] = useState<Pane>(() => {
    const saved = localStorage.getItem("pane");
    return saved === "bottom" || saved === "hidden" ? saved : "right";
  });
  useEffect(() => localStorage.setItem("pane", pane), [pane]);
  const [snippet, setSnippet] = useState(() => localStorage.getItem("snippet") !== "off");
  useEffect(() => {
    localStorage.setItem("theme", theme);
    const dark = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      document.documentElement.dataset.theme = theme === "system" ? (dark.matches ? "dark" : "light") : theme;
    };
    apply();
    dark.addEventListener("change", apply);
    return () => dark.removeEventListener("change", apply);
  }, [theme]);
  useEffect(() => localStorage.setItem("snippet", snippet ? "on" : "off"), [snippet]);
  return { theme, setTheme, snippet, setSnippet, pane, setPane };
}

/** How the messages are checked while they are written. Its language is apart from the one of the window. */
export function useWriting() {
  const [spelling, setSpelling] = useState(() => localStorage.getItem("spelling") !== "off");
  const [correcting, setCorrecting] = useState(() => localStorage.getItem("correct-typing") === "on");
  const [language, setLanguage] = useState(() => readLanguage("writing-language"));
  useEffect(() => localStorage.setItem("spelling", spelling ? "on" : "off"), [spelling]);
  useEffect(() => localStorage.setItem("correct-typing", correcting ? "on" : "off"), [correcting]);
  useEffect(() => localStorage.setItem("writing-language", language), [language]);
  return { spelling, setSpelling, correcting, setCorrecting, language, setLanguage, dictionary: spelling ? dictionaryOf(language) : null };
}

/** `null`: nido does not have the one of the system, and another would mark everything. */
export const dictionaryOf = (choice: LanguageChoice): Language | null => {
  if (choice !== "system") return choice;
  const system = navigator.language.slice(0, 2).toLowerCase();
  return system === "es" || system === "en" ? system : null;
};
