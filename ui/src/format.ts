import { locale, t } from "./i18n";

const make = (tag: string) => ({
  tag,
  time: new Intl.DateTimeFormat(tag, { hour: "2-digit", minute: "2-digit" }),
  day: new Intl.DateTimeFormat(tag, { day: "numeric", month: "short" }),
  year: new Intl.DateTimeFormat(tag, { day: "numeric", month: "short", year: "2-digit" }),
  full: new Intl.DateTimeFormat(tag, { dateStyle: "medium", timeStyle: "short" }),
  relative: new Intl.RelativeTimeFormat(tag, { style: "short" }),
  number: new Intl.NumberFormat(tag),
});
let made = make(locale());
/** The formats of the language in use. They are slow to make, and every row needs them. */
const formats = () => (made.tag === locale() ? made : (made = make(locale())));

/** Today shows the hour; this year, day and month; before that, with the year. */
export function shortDate(seconds: number | null, now = new Date()): string {
  if (seconds === null) return "";
  const date = new Date(seconds * 1000);
  // An out-of-range date would make `format` throw and blank the whole window.
  if (Number.isNaN(date.getTime())) return "";
  if (date.toDateString() === now.toDateString()) return formats().time.format(date);
  return (date.getFullYear() === now.getFullYear() ? formats().day : formats().year).format(date);
}

export function longDate(seconds: number | null): string {
  if (seconds === null) return "";
  const date = new Date(seconds * 1000);
  return Number.isNaN(date.getTime()) ? "" : formats().full.format(date);
}

export const number = (n: number) => formats().number.format(n);

/** How long ago the last sync was (both in milliseconds). */
export function syncedAgo(then: number, now = Date.now()): string {
  const minutes = Math.floor((now - then) / 60_000);
  if (minutes < 1) return t("Sincronizado ahora");
  const { relative } = formats();
  return t("Sincronizado {when}", { when: minutes < 60 ? relative.format(-minutes, "minute") : relative.format(-Math.floor(minutes / 60), "hour") });
}

export function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** For comparing text: without case nor accents. */
export const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/ς/g, "σ");
