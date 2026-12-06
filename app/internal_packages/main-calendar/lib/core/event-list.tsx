import React from 'react';
import moment, { Moment } from 'moment';
import { Calendar, localized } from 'mailspring-exports';
import { ScrollRegion } from 'mailspring-component-kit';
import { EventOccurrence, isTimed, occurrenceStartUnix } from './calendar-data-source';
import { calcColor } from './calendar-helpers';

interface EventListProps {
  events: EventOccurrence[];
  // Events that started earlier are listed under this day.
  from: Moment;
  searching: boolean;
  calendars: Calendar[];
  onOpen: (event: EventOccurrence, anchor: HTMLElement) => void;
}

// An agenda: the day in a column of its own that stays put while its events scroll by, then
// each event with its times, a dot in its calendar's colour, its title and its calendar.
export function EventList({ events, from, searching, calendars, onOpen }: EventListProps) {
  const now = moment();
  const days = new Map<string, EventOccurrence[]>();
  // Search results come ordered already: upcoming first, then the past.
  const sorted = searching
    ? events
    : [...events].sort((a, b) => occurrenceStartUnix(a) - occurrenceStartUnix(b));
  for (const e of sorted) {
    const key = moment.max(moment.unix(occurrenceStartUnix(e)), from).format('YYYY-MM-DD');
    days.set(key, [...(days.get(key) || []), e]);
  }

  if (!days.size) {
    return (
      <p className="event-list-empty">
        {localized(searching ? 'No results' : 'No more events this month')}
      </p>
    );
  }

  const nowLine = (
    <div key="now" className="event-list-now">
      {now.format('LT')}
    </div>
  );

  return (
    <ScrollRegion className="calendar-event-list-body">
      {[...days].map(([key, list]) => {
        const day = moment(key, 'YYYY-MM-DD');
        const today = day.isSame(now, 'day');
        const rows: React.ReactNode[] = [];
        let nowShown = !today || searching;
        for (const e of list) {
          if (!nowShown && isTimed(e) && e.start >= now.unix()) {
            rows.push(nowLine);
            nowShown = true;
          }
          const past = isTimed(e) && e.end <= now.unix();
          const calendar = calendars.find((c) => c.id === e.calendarId);
          const meta = [e.location, calendar && calendar.name].filter(Boolean).join(' · ');
          rows.push(
            <button
              key={e.id}
              className={`event-list-row${past ? ' past' : ''}`}
              style={{ ['--c' as any]: calcColor(e.calendarId) }}
              onClick={(ev) => onOpen(e, ev.currentTarget)}
            >
              <span className="event-list-time">
                {isTimed(e) ? (
                  <>
                    {moment.unix(e.start).format('LT')}
                    <i>{moment.unix(e.end).format('LT')}</i>
                  </>
                ) : (
                  localized('All day')
                )}
              </span>
              <span className="event-list-text">
                <b>{e.title || localized('(No Subject)')}</b>
                {meta && <small>{meta}</small>}
              </span>
            </button>
          );
        }
        if (!nowShown) rows.push(nowLine);
        return (
          <section key={key} className="event-list-day">
            <h3 className={`event-list-date${today ? ' today' : ''}`} aria-label={day.format('LL')}>
              <small>{day.format('ddd')}</small>
              <b>{day.format('D')}</b>
              {!day.isSame(now, 'month') && (
                <small>{day.format(day.isSame(now, 'year') ? 'MMM' : "MMM 'YY")}</small>
              )}
            </h3>
            <div className="event-list-events">{rows}</div>
          </section>
        );
      })}
    </ScrollRegion>
  );
}
