import React from 'react';
import moment, { Moment } from 'moment-timezone';
import { localized } from 'mailspring-exports';
import { Disposable } from 'rx-core';
import { MailspringCalendarViewProps } from './mailspring-calendar';
import { CalendarView } from './calendar-constants';
import { EventOccurrence } from './calendar-data-source';
import { DayIndicator, dayMark } from './day-chip';

interface YearViewState {
  events: EventOccurrence[];
}

/**
 * Apple Calendar's year: the twelve months as small grids, with the mini month's indicator under
 * each day that has events. A day opens the day view; a month's name opens the month view.
 */
export class YearView extends React.Component<MailspringCalendarViewProps, YearViewState> {
  static displayName = 'YearView';

  _sub?: Disposable;
  state: YearViewState = { events: [] };

  componentDidMount() {
    this._subscribe();
  }

  componentDidUpdate(prevProps: MailspringCalendarViewProps) {
    if (
      !prevProps.focusedMoment.isSame(this.props.focusedMoment, 'year') ||
      prevProps.disabledCalendars !== this.props.disabledCalendars
    ) {
      this._subscribe();
    }
  }

  componentWillUnmount() {
    this._sub?.dispose();
  }

  _subscribe() {
    const year = moment(this.props.focusedMoment).startOf('year');
    this._sub?.dispose();
    this._sub = this.props.dataSource
      .buildObservable({
        disabledCalendars: this.props.disabledCalendars,
        startUnix: moment(year).startOf('week').unix(),
        endUnix: moment(year).endOf('year').endOf('week').unix(),
      })
      .subscribe(({ events }) => this.setState({ events }));
  }

  _openMonth(month: Moment) {
    // In this order: the view change keeps the old date, the date change then wins.
    this.props.onChangeView(CalendarView.MONTH);
    this.props.onChangeFocusedMoment(month);
  }

  _renderMonth(month: Moment) {
    const { events } = this.state;
    const today = moment();
    const start = moment(month).startOf('week');
    const days: React.ReactNode[] = [];
    for (let i = 0; i < 42; i++) {
      const day = moment(start).add(i, 'days');
      const inMonth = day.isSame(month, 'month');
      const isToday = inMonth && day.isSame(today, 'day');
      days.push(
        <button
          key={i}
          type="button"
          className={`year-day${inMonth ? '' : ' other'}${isToday ? ' today' : ''}`}
          tabIndex={inMonth ? 0 : -1}
          aria-label={day.format('LL')}
          onClick={() => this.props.onOpenDay(day)}
        >
          <span className="year-day-number">{day.date()}</span>
          {inMonth && <DayIndicator mark={dayMark(events, day)} />}
        </button>
      );
    }
    return (
      <section key={month.month()} className="year-month">
        <button
          type="button"
          className={`year-month-title${month.isSame(today, 'month') ? ' current' : ''}`}
          title={localized('Month')}
          onClick={() => this._openMonth(month)}
        >
          {month.format('MMMM')}
        </button>
        <div className="year-weekdays" aria-hidden="true">
          {[0, 1, 2, 3, 4, 5, 6].map((d) => (
            <span key={d}>{moment(start).add(d, 'days').format('dd')}</span>
          ))}
        </div>
        <div className="year-days">{days}</div>
      </section>
    );
  }

  render() {
    const year = moment(this.props.focusedMoment).startOf('year');
    return (
      <div className="calendar-view year-view">
        <div className="year-grid">
          {Array.from({ length: 12 }, (_, m) => this._renderMonth(moment(year).add(m, 'months')))}
        </div>
      </div>
    );
  }
}
