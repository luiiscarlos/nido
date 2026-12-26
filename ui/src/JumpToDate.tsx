import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Popover } from "radix-ui";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { btn, menuBox } from "./components/ui";
import { locale, t } from "./i18n";

const shift = (d: Date, days: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
/** The same day of another month, or its last one if it is shorter. */
const shiftMonth = (d: Date, months: number) =>
  new Date(d.getFullYear(), d.getMonth() + months, Math.min(d.getDate(), new Date(d.getFullYear(), d.getMonth() + months + 1, 0).getDate()));

/** Where the list starts to show the mail of `day`: its end, or its beginning if the oldest goes first. `null`: at the top. */
export const startAt = (day: Date, reversed: boolean): number | null =>
  !reversed && day >= shift(new Date(), 0) ? null : (reversed ? shift(day, 0) : shift(day, 1)).getTime() / 1000;
/** The day `start` is for. */
export const dayOf = (start: number, reversed: boolean) => shift(new Date((reversed ? start : start - 1) * 1000), 0);

/** 0 is Sunday. Monday where the system does not say. */
function firstWeekday(): number {
  const region = new Intl.Locale(locale()) as Intl.Locale & { getWeekInfo?: () => { firstDay: number } };
  return (region.getWeekInfo?.().firstDay ?? 1) % 7;
}

/** A calendar under `at`. A click on a day chooses it; the arrows move between days and months. */
export function JumpToDate({ at, day, onPick, onClose }: { at: HTMLElement; day: Date | null; onPick: (day: Date) => void; onClose: () => void }) {
  const today = shift(new Date(), 0);
  // The day the keyboard is on: its month is the one shown.
  const [on, setOn] = useState(day ?? today);
  const moved = useRef(false);
  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (moved.current) grid.current?.querySelector<HTMLElement>("[tabindex='0']")?.focus();
    moved.current = false;
  }, [on]);
  const go = (next: Date) => setOn(next > today ? today : next);
  const keys = (e: KeyboardEvent) => {
    const next = { ArrowLeft: () => shift(on, -1), ArrowRight: () => shift(on, 1), ArrowUp: () => shift(on, -7), ArrowDown: () => shift(on, 7), PageUp: () => shiftMonth(on, e.shiftKey ? -12 : -1), PageDown: () => shiftMonth(on, e.shiftKey ? 12 : 1) }[e.key];
    if (!next) return;
    e.preventDefault();
    moved.current = true;
    go(next());
  };
  const pick = (d: Date) => { onClose(); onPick(d); };
  const first = new Date(on.getFullYear(), on.getMonth(), 1);
  const week = firstWeekday();
  const blank = (first.getDay() - week + 7) % 7;
  const days = Array.from({ length: new Date(on.getFullYear(), on.getMonth() + 1, 0).getDate() }, (_, i) => shift(first, i));
  const format = (d: Date, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale(), options).format(d);
  const month = format(first, { month: "long", year: "numeric" });
  const last = first.getFullYear() === today.getFullYear() && first.getMonth() === today.getMonth();
  const quick = "h-7 whitespace-nowrap rounded-full bg-primary/6 px-[11px] text-xs hover:bg-primary/14";
  const point = useRef(at);
  return (
    <Popover.Root open onOpenChange={(open) => !open && onClose()}>
      <Popover.Anchor virtualRef={point} />
      <Popover.Portal>
        <Popover.Content
          aria-label={t("Saltar a una fecha")}
          align="end"
          sideOffset={4}
          collisionPadding={8}
          className={`${menuBox} w-72! p-3!`}
          onOpenAutoFocus={(e) => { e.preventDefault(); grid.current?.querySelector<HTMLElement>("[tabindex='0']")?.focus(); }}
          onCloseAutoFocus={(e) => { e.preventDefault(); at.focus(); }}
        >
          <div className="mb-2.5 flex gap-[5px]">
            <button type="button" className={quick} onClick={() => pick(today)}>{t("Hoy")}</button>
            <button type="button" className={quick} onClick={() => pick(shift(today, -7))}>{t("Hace 7 días")}</button>
            <button type="button" className={quick} onClick={() => pick(shiftMonth(today, -1))}>{t("Hace un mes")}</button>
          </div>
          <div className="mb-1 flex items-center">
            <span aria-live="polite" className="flex-1 pl-2 text-[13px] font-semibold first-letter:uppercase">{month}</span>
            <button type="button" aria-label={t("Mes anterior")} className={`${btn.icon} size-7!`} onClick={() => go(shiftMonth(on, -1))}><ChevronLeft size={14} aria-hidden /></button>
            {/* At the last month it is disabled, and the focus goes to the days instead of getting lost. */}
            <button type="button" aria-label={t("Mes siguiente")} disabled={last} className={`${btn.icon} size-7!`} onClick={() => { const next = shiftMonth(on, 1); moved.current = next >= new Date(today.getFullYear(), today.getMonth(), 1); go(next); }}><ChevronRight size={14} aria-hidden /></button>
          </div>
          <div ref={grid} role="group" aria-label={month} onKeyDown={keys} className="grid grid-cols-7 gap-0.5 text-center">
            {/* 2 January 2000 was a Sunday. */}
            {Array.from({ length: 7 }, (_, i) => <span key={i} aria-hidden className="h-[26px] text-[11px] leading-[26px] text-subtle-foreground">{format(new Date(2000, 0, 2 + week + i), { weekday: "narrow" })}</span>)}
            {days.map((d, i) => {
              const chosen = day?.getTime() === d.getTime();
              const now = d.getTime() === today.getTime();
              return (
                <button
                  key={i}
                  type="button"
                  style={i === 0 ? { gridColumnStart: blank + 1 } : undefined}
                  aria-label={format(d, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
                  aria-pressed={chosen}
                  aria-current={now ? "date" : undefined}
                  tabIndex={d.getTime() === on.getTime() ? 0 : -1}
                  disabled={d > today}
                  className={`h-8 rounded-full text-[12.5px] tabular-nums disabled:opacity-35 ${chosen ? "bg-primary font-semibold text-primary-foreground" : `enabled:hover:bg-accent ${now ? "font-semibold shadow-[inset_0_0_0_1px_var(--border)]" : ""}`}`}
                  onClick={() => pick(d)}
                >
                  {d.getDate()}
                </button>
              );
            })}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
