import React from 'react';
import moment, { Moment } from 'moment';
import { localized } from 'mailspring-exports';
import { ScrollRegion } from 'mailspring-component-kit';
import { EventOccurrence, isTimed, occurrenceStartUnix } from './calendar-data-source';
import { calcColor } from './calendar-helpers';

interface EventListProps {
  events: EventOccurrence[];
  // Events that started earlier are listed under this day.
  from: Moment;
  searching: boolean;
  onOpen: (event: EventOccurrence, anchor: HTMLElement) => void;
}

// Apple Calendar's list: a sticky heading per day, then each event with a dot in its
// calendar's colour, its title and place, and its times on the right.
export function EventList({ events, from, searching, onOpen }: EventListProps) {
  const now = moment();
  const days = new Map<string, EventOccurrence[]>();
  const sorted = [...events].sort((a, b) => occurrenceStartUnix(a) - occurrenceStartUnix(b));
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

  return (
    <ScrollRegion className="calendar-event-list-body">
      {[...days].map(([key, list]) => {
        const day = moment(key, 'YYYY-MM-DD');
        const today = day.isSame(now, 'day');
        const tomorrow = day.isSame(moment(now).add(1, 'day'), 'day');
        const name = day.format('dddd');
        const rows: React.ReactNode[] = [];
        let nowShown = !today;
        for (const e of list) {
          if (!nowShown && isTimed(e) && e.start >= now.unix()) {
            rows.push(<div key="now" className="event-list-now" />);
            nowShown = true;
          }
          const past = isTimed(e) && e.end <= now.unix();
          rows.push(
            <button
              key={e.id}
              className={`event-list-row${past ? ' past' : ''}`}
              style={{ ['--c' as any]: calcColor(e.calendarId) }}
              onClick={(ev) => onOpen(e, ev.currentTarget)}
            >
              <span className="event-list-text">
                <b>{e.title || localized('(No Subject)')}</b>
                {e.location && <small>{e.location}</small>}
              </span>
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
            </button>
          );
        }
        if (!nowShown) rows.push(<div key="now" className="event-list-now" />);
        return (
          <section key={key}>
            <h3 className={`event-list-day${today ? ' today' : ''}`}>
              <b>
                {today
                  ? localized('Today')
                  : tomorrow
                  ? localized('Tomorrow')
                  : name[0].toUpperCase() + name.slice(1)}
              </b>
              <span>{`${today || tomorrow ? `${name} ` : ''}${day.format('D MMM')}`}</span>
            </h3>
            {rows}
          </section>
        );
      })}
    </ScrollRegion>
  );
}
