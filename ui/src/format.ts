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
