import React from 'react';
import classnames from 'classnames';
import { Moment } from 'moment-timezone';
import { CalendarDateUtils } from 'mailspring-exports';
import { EventOccurrence, eventCoversDate } from './calendar-data-source';
import { calcColor } from './calendar-helpers';

/** A day's events counted per calendar, the busiest calendar first. */
export type DayMark = { color: string; count: number }[];

export function dayMark(events: EventOccurrence[], day: Moment): DayMark {
  const date = CalendarDateUtils.calendarDateFromParts(day.year(), day.month() + 1, day.date());
  const counts = new Map<string, number>();
  for (const e of events) {
    if (e.isCancelled || e.isDragPreview || !eventCoversDate(e, date)) continue;
    counts.set(e.calendarId, (counts.get(e.calendarId) || 0) + 1);
  }
  return [...counts]
    .sort((a, b) => b[1] - a[1])
    .map(([calendarId, count]) => ({ color: calcColor(calendarId), count }));
}

/**
 * A dot for one event that stretches into a bar (up to 20px) as the day fills, split into one
 * segment per calendar in proportion to its events.
 */
export function DayIndicator({ mark }: { mark: DayMark }) {
  const total = mark.reduce((n, m) => n + m.count, 0);
  if (!total) return null;
  return (
    <i
      className="day-indicator"
      style={{ width: Math.min(5 + (total - 1) * 5, 20) }}
      aria-hidden="true"
    >
      {mark.map((m, idx) => (
        <b key={idx} style={{ flexGrow: m.count, background: m.color }} />
      ))}
    </i>
  );
}

/** The day heading shared by the week view and the day view's strip; it opens that day. */
export function DayChip({
  day,
  today,
  selected,
  mark,
  onClick,
}: {
  day: Moment;
  today: boolean;
  selected?: boolean;
  mark: DayMark;
  onClick: (day: Moment) => void;
}) {
  return (
    <button
      type="button"
      className={classnames('day-chip', { today, selected })}
      aria-current={selected ? 'date' : undefined}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={() => onClick(day)}
    >
      <span className="day-chip-label">
        <span className="day-chip-weekday">{day.format('ddd')}</span>
        <span className="day-chip-number">{day.format('D')}</span>
      </span>
      <DayIndicator mark={mark} />
    </button>
  );
}
