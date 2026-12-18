const time = new Intl.DateTimeFormat("es", { hour: "2-digit", minute: "2-digit" });
const day = new Intl.DateTimeFormat("es", { day: "numeric", month: "short" });
const year = new Intl.DateTimeFormat("es", { day: "numeric", month: "short", year: "2-digit" });

/** Today shows the hour; this year, day and month; before that, with the year. */
export function shortDate(seconds: number | null, now = new Date()): string {
  if (seconds === null) return "";
  const date = new Date(seconds * 1000);
  // An out-of-range date would make `format` throw and blank the whole window.
  if (Number.isNaN(date.getTime())) return "";
  if (date.toDateString() === now.toDateString()) return time.format(date);
  return (date.getFullYear() === now.getFullYear() ? day : year).format(date);
}

const full = new Intl.DateTimeFormat("es", { dateStyle: "medium", timeStyle: "short" });

export function longDate(seconds: number | null): string {
  if (seconds === null) return "";
  const date = new Date(seconds * 1000);
  return Number.isNaN(date.getTime()) ? "" : full.format(date);
}

const relative = new Intl.RelativeTimeFormat("es", { style: "short" });

/** How long ago `then` was (both in milliseconds). */
export function ago(then: number, now = Date.now()): string {
  const minutes = Math.floor((now - then) / 60_000);
  if (minutes < 1) return "ahora";
  return minutes < 60 ? relative.format(-minutes, "minute") : relative.format(-Math.floor(minutes / 60), "hour");
}

export function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** For comparing text: without case nor accents. */
export const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/ς/g, "σ");
