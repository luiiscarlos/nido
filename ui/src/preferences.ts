import { useEffect, useState, useSyncExternalStore } from "react";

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
