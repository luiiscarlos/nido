import { locale, t } from "./i18n";

/** How the hours are shown: 17:30 or 5:30 PM. */
export type Clock = "24" | "12";

const KEY = "clock";
let clock: Clock = localStorage.getItem(KEY) === "12" ? "12" : "24";

const make = (tag: string) => ({
  tag,
  clock,
  // `hourCycle` and not `hour12: false`, which shows midnight as 24:00 in some regions.
  time: new Intl.DateTimeFormat(tag, clock === "12" ? { hour: "numeric", minute: "2-digit", hourCycle: "h12" } : { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
  day: new Intl.DateTimeFormat(tag, { day: "numeric", month: "short" }),
  year: new Intl.DateTimeFormat(tag, { day: "numeric", month: "short", year: "2-digit" }),
  full: new Intl.DateTimeFormat(tag, { dateStyle: "medium", timeStyle: "short", hourCycle: clock === "12" ? "h12" : "h23" }),
  relative: new Intl.RelativeTimeFormat(tag, { style: "short" }),
  number: new Intl.NumberFormat(tag),
});
let made = make(locale());
/** The formats of the language and the clock in use. They are slow to make, and every row needs them. */
const formats = () => (made.tag === locale() && made.clock === clock ? made : (made = make(locale())));

export const currentClock = () => clock;

/** Whoever calls it draws the window again. */
export function saveClock(next: Clock) {
  localStorage.setItem(KEY, next);
  clock = next;
}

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
