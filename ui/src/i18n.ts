import { useSyncExternalStore } from "react";
import { en } from "./en";

export type Language = "es" | "en";
/** What the person chose: one of them, or the one of the system. */
export type LanguageChoice = "system" | Language;

/** A text of the interface, in Spanish. Without its translation in `en.ts` it does not compile. */
export type Text = keyof typeof en;

const KEY = "language";
const read = (): LanguageChoice => {
  const saved = localStorage.getItem(KEY);
  return saved === "es" || saved === "en" ? saved : "system";
};
const resolve = (choice: LanguageChoice): Language =>
  choice !== "system" ? choice : /^es\b/i.test(navigator.language) ? "es" : "en";

let choice = read();
let current = resolve(choice);
document.documentElement.lang = current;
const listeners = new Set<() => void>();

export const language = () => current;

/** With the region of the system when it is the same language: it decides how dates look. */
export const locale = () => (navigator.language.toLowerCase().startsWith(current) ? navigator.language : current);

export function setLanguage(next: LanguageChoice) {
  localStorage.setItem(KEY, next);
  choice = next;
  current = resolve(next);
  document.documentElement.lang = current;
  listeners.forEach((changed) => changed());
}

/** Used at the root: a change draws everything again and keeps what is being written. */
export const useLanguage = () =>
  useSyncExternalStore(
    (changed) => {
      listeners.add(changed);
      return () => listeners.delete(changed);
    },
    () => choice,
  );

/** `text` in the language of the window, with its `{names}` filled in. Call it while drawing, never when a module loads. */
export function t(text: Text, values: Record<string, string | number> = {}): string {
  const said: string = current === "es" ? text : en[text];
  return said.replace(/\{(\w+)\}/g, (whole, name) => String(values[name] ?? whole));
}

const standard: Record<string, Text> = {
  inbox: "Bandeja de entrada", unread: "No leídos", starred: "Destacados", flagged: "Con bandera", sent: "Enviados",
  me: "Para mí o en copia", attachments: "Adjuntos", today: "Hoy", muted: "Hilos silenciados",
  drafts: "Borradores", archive: "Archivados", trash: "Papelera", spam: "Spam",
};

/** The ones each account has too, when they gather those of several. */
const all: Record<string, Text> = {
  inbox: "Todas las entradas", sent: "Todos los enviados", drafts: "Todos los borradores",
  archive: "Todos los archivados", trash: "Toda la papelera", spam: "Todo el spam",
};

/** A view of all the accounts goes by its id, a mailbox of one by its role, and a label or the inbox of an account by its own name. */
export const viewName = (v: { id: string; role?: string | null; name?: string | null; together?: boolean }) => {
  const ours = (v.together && all[v.id]) || standard[v.role ?? v.id];
  return ours ? t(ours) : (v.name ?? "");
};
