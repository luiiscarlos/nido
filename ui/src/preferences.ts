import { useEffect, useState, useSyncExternalStore } from "react";
import { setSmoothScroll } from "./smoothScroll";
import { type Dictionary, type Notices, api } from "./api";
import { type Clock, currentClock, saveClock } from "./format";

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
  const [smooth, setSmooth] = useState(() => localStorage.getItem("smoothScroll") !== "off");
  useEffect(() => {
    localStorage.setItem("smoothScroll", smooth ? "on" : "off");
    setSmoothScroll(smooth);
  }, [smooth]);
  const [photos, setPhotos] = useState(() => localStorage.getItem("photos") === "on");
  useEffect(() => localStorage.setItem("photos", photos ? "on" : "off"), [photos]);
  const [closing, setClosing] = useState(currentClosing);
  useEffect(() => localStorage.setItem("closing", closing), [closing]);
  const [clock, setClock] = useState(currentClock);
  const chooseClock = (next: Clock) => {
    saveClock(next);
    setClock(next);
  };
  return { theme, setTheme, snippet, setSnippet, photos, setPhotos, smooth, setSmooth, pane, setPane, clock, setClock: chooseClock, closing, setClosing };
}

/** When an open conversation is marked as read: after these seconds, or only by hand. */
export type MarkRead = "0" | "5" | "120" | "never";

/** What closing the window does: nido goes on next to the clock, or in the taskbar, or ends. */
export type Closing = "background" | "minimize" | "quit";

export const currentClosing = (): Closing => {
  const saved = localStorage.getItem("closing");
  return saved === "minimize" || saved === "quit" ? saved : "background";
};

export const currentNotices = (): Notices => {
  const saved = localStorage.getItem("notices");
  return saved === "plain" || saved === "off" ? saved : "full";
};

export function useReading() {
  const [markRead, setMarkRead] = useState<MarkRead>(() => {
    const saved = localStorage.getItem("mark-read");
    return saved === "5" || saved === "120" || saved === "never" ? saved : "0";
  });
  useEffect(() => localStorage.setItem("mark-read", markRead), [markRead]);
  const [notices, setNotices] = useState(currentNotices);
  useEffect(() => localStorage.setItem("notices", notices), [notices]);
  return { markRead, setMarkRead, notices, setNotices };
}

/** Seconds a message is held after Send, to take it back. `0`: it goes at once. */
export type Undo = "0" | "5" | "10" | "30" | "60";

/** How the messages are checked while they are written. Its language is apart from the one of the window. */
export function useWriting() {
  const [spelling, setSpelling] = useState(() => localStorage.getItem("spelling") !== "off");
  const [correcting, setCorrecting] = useState(() => localStorage.getItem("correct-typing") === "on");
  /** The code of a dictionary, or `system`. */
  const [language, setLanguage] = useState(() => localStorage.getItem("writing-language") ?? "system");
  useEffect(() => localStorage.setItem("spelling", spelling ? "on" : "off"), [spelling]);
  useEffect(() => localStorage.setItem("correct-typing", correcting ? "on" : "off"), [correcting]);
  useEffect(() => localStorage.setItem("writing-language", language), [language]);
  const [undo, setUndo] = useState<Undo>(() => {
    const saved = localStorage.getItem("undo-send");
    return saved === "0" || saved === "10" || saved === "30" || saved === "60" ? saved : "5";
  });
  useEffect(() => localStorage.setItem("undo-send", undo), [undo]);

  const [dictionaries, setDictionaries] = useState<Dictionary[]>([]);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const attempt = async (job: () => Promise<void>) => {
    setError(null);
    try {
      await job();
    } catch (e) {
      setError(String(e));
    }
    await api.dictionaries().then(setDictionaries, (e) => setError(String(e)));
  };
  useEffect(() => void attempt(async () => {}), []);
  const of = (choice: string) => dictionaries.find((d) => d.code === (choice === "system" ? systemCode(dictionaries) : choice));
  /** Downloads its dictionary if it is not here yet. Until then, the one before goes on. */
  const choose = async (choice: string) => {
    const wanted = of(choice);
    if (!wanted || wanted.ready) return setLanguage(choice);
    setDownloading(true);
    await attempt(async () => {
      await api.downloadDictionary(wanted.code);
      setLanguage(choice);
    });
    setDownloading(false);
  };
  const remove = (code: string) => attempt(() => api.removeDictionary(code));

  const chosen = of(language);
  return {
    undo, setUndo, spelling, setSpelling, correcting, setCorrecting, language, choose, dictionaries, remove, downloading, error,
    /** The one of the chosen language. Nido may not have it, or not yet. */
    chosen,
    /** The one to check with. `null`: nothing is checked. */
    dictionary: spelling && chosen?.ready ? chosen.code : null,
  };
}

/** The one of the region if there is one; if not, any of the same language. */
const systemCode = (dictionaries: Dictionary[]) => {
  const system = navigator.language.toLowerCase();
  const plain = (code: string) => code.toLowerCase().split("-")[0];
  return (dictionaries.find((d) => d.code.toLowerCase() === system) ?? dictionaries.find((d) => plain(d.code) === plain(system)))?.code;
};
