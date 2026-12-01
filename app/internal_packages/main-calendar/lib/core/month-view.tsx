import React from 'react';
import moment, { Moment } from 'moment-timezone';
import { InjectedComponentSet } from 'mailspring-component-kit';
import { CalendarDateUtils } from 'mailspring-exports';
import { MailspringCalendarViewProps } from './mailspring-calendar';
import { CalendarEventContainer } from './calendar-event-container';
import { CalendarView } from './calendar-constants';
import { EventOccurrence, eventCoversDate } from './calendar-data-source';
import { Disposable } from 'rx-core';
import { MonthViewDayCell } from './month-view-day-cell';
import { getEventsWithDragPreview } from './calendar-drag-utils';
import { SwipePager, prefersReducedMotion } from './swipe-pager';

const DAYS_IN_WEEK = 7;
const MAX_VISIBLE_EVENTS = 5;

interface MonthViewState {
  events: EventOccurrence[];
  // A new month's events are still loading; the old month's are hidden so they don't flash in.
  loading: boolean;
}

export class MonthView extends React.Component<MailspringCalendarViewProps, MonthViewState> {
  static displayName = 'MonthView';

  _mounted = false;
  _sub?: Disposable;
  _grid = React.createRef<HTMLDivElement>();
  _pager = new SwipePager(
    () => [this._grid.current].filter(Boolean),
    (dir) => this.props.onChangeFocusedMoment(moment(this.props.focusedMoment).add(dir, 'month'))
  );

  constructor(props: MailspringCalendarViewProps) {
    super(props);
    this.state = {
      events: [],
      loading: true,
    };
  }

  componentDidMount() {
    this._mounted = true;
    this.updateSubscription();
  }

  componentDidUpdate(prevProps: MailspringCalendarViewProps, prevState: MonthViewState) {
    // Runs after the new month is in the DOM, so the slide is visible from its first frame.
    if (prevProps.focusedMoment !== this.props.focusedMoment) {
      this._pager.enterIfPending();
    }
    if (prevState.loading && !this.state.loading) {
      this._fadeInEvents();
    }
    if (!prevProps.focusedMoment.isSame(this.props.focusedMoment, 'month')) {
      this.setState({ loading: true });
    }
    if (
      prevProps.focusedMoment !== this.props.focusedMoment ||
      prevProps.disabledCalendars !== this.props.disabledCalendars
    ) {
      this.updateSubscription();
    }
  }

  componentWillUnmount() {
    this._mounted = false;
    this._pager.dispose();
    this._sub && this._sub.dispose();
  }

  updateSubscription() {
    const { monthStart, monthEnd } = this._calculateMonthRange();

    this._sub && this._sub.dispose();
    this._sub = this.props.dataSource
      .buildObservable({
        disabledCalendars: this.props.disabledCalendars,
        startUnix: monthStart.unix(),
        endUnix: monthEnd.unix(),
      })
      .subscribe((state) => {
        if (this._mounted) {
          this.setState({ ...state, loading: false });
        }
      });
  }

  _calculateMonthRange() {
    const { focusedMoment } = this.props;

    // Get the first day of the month
    const monthStart = moment(focusedMoment).startOf('month').startOf('week');
    // Get the last day of the month view (may include days from next month)
    const monthEnd = moment(focusedMoment).endOf('month').endOf('week');

    return { monthStart, monthEnd };
  }

  _getWeeksInMonth(): Moment[][] {
    const { monthStart, monthEnd } = this._calculateMonthRange();
    const weeks: Moment[][] = [];
    const current = moment(monthStart);

    while (current.isSameOrBefore(monthEnd)) {
      const week: Moment[] = [];
      for (let i = 0; i < DAYS_IN_WEEK; i++) {
        week.push(moment(current));
        current.add(1, 'day');
      }
      weeks.push(week);
    }

    return weeks;
  }

  _getEventsForDay(day: Moment): EventOccurrence[] {
    const date = CalendarDateUtils.calendarDateFromUnix(day.unix());
    if (this.state.loading) return [];
    const events = getEventsWithDragPreview(this.state.events, this.props.dragState);

    return events.filter((event) => eventCoversDate(event, date));
  }

  _isToday(day: Moment): boolean {
    const now = moment();
    return day.isSame(now, 'day');
  }

  _isCurrentMonth(day: Moment): boolean {
    return day.month() === this.props.focusedMoment.month();
  }

  _onDayClick = (day: Moment) => {
    // Navigate to week view centered on this day
    this.props.onChangeFocusedMoment(day);
    this.props.onChangeView(CalendarView.WEEK);
  };

  _onWheel = (e: React.WheelEvent) => {
    this._pager.onWheel(Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY);
  };

  _fadeInEvents() {
    if (prefersReducedMotion()) return;
    this._grid.current
      ?.querySelectorAll('.month-view-event')
      .forEach((el) => el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150 }));
  }

  _renderWeekdayHeaders() {
    const weekdays = moment.weekdaysShort();
    return (
      <div className="month-view-weekday-headers">
        {weekdays.map((day, idx) => (
          <div key={idx} className="month-view-weekday-header">
            {day}
          </div>
        ))}
        {this.state.loading && <div className="month-view-loading" />}
      </div>
    );
  }

  _renderWeek(week: Moment[], weekIdx: number) {
    return (
      <div className="month-view-week" key={weekIdx}>
        {week.map((day, dayIdx) => {
          const events = this._getEventsForDay(day);
          return (
            <MonthViewDayCell
              key={dayIdx}
              day={day}
              events={events}
              isToday={this._isToday(day)}
              isCurrentMonth={this._isCurrentMonth(day)}
              maxVisibleEvents={MAX_VISIBLE_EVENTS}
              focusedEvent={this.props.focusedEvent}
              selectedEvents={this.props.selectedEvents}
              onEventClick={this.props.onEventClick}
              onEventDoubleClick={this.props.onEventDoubleClick}
              onEventFocused={this.props.onEventFocused}
              onDayClick={this._onDayClick}
              dragState={this.props.dragState}
              onEventDragStart={this.props.onEventDragStart}
              readOnlyCalendarIds={this.props.readOnlyCalendarIds}
            />
          );
        })}
      </div>
    );
  }

  render() {
    const weeks = this._getWeeksInMonth();

    return (
      <div className="calendar-view month-view">
        <CalendarEventContainer
          onCalendarMouseUp={this.props.onCalendarMouseUp}
          onCalendarMouseDown={this.props.onCalendarMouseDown}
          onCalendarMouseMove={this.props.onCalendarMouseMove}
          onCalendarClick={this.props.onCalendarClick}
          onCalendarDoubleClick={this.props.onCalendarDoubleClick}
        >
          <div className="top-banner">
            <InjectedComponentSet matching={{ role: 'Calendar:Week:Banner' }} direction="row" />
          </div>

          <div className="month-view-grid-container">
            {this._renderWeekdayHeaders()}
            <div className="month-view-grid" ref={this._grid} onWheel={this._onWheel}>
              {weeks.map((week, idx) => this._renderWeek(week, idx))}
            </div>
          </div>
        </CalendarEventContainer>
      </div>
    );
  }
}
