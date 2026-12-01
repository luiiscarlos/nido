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

const DAYS_IN_WEEK = 7;
const MAX_VISIBLE_EVENTS = 5;
// Wheel distance that flips the month: one mouse-wheel notch (~100px) or a short trackpad swipe.
const SWIPE_THRESHOLD = 80;
// A pause this long ends the gesture, so trackpad inertia can't flip a second month.
const GESTURE_END_MS = 160;
const SWIPE_FOLLOW = 0.3;
const ENTER_OFFSET = 40;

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
  _swipe = 0;
  _swipeLocked = false;
  _swipeEnd?: number;
  _anim?: Animation;
  _enterDir = 0;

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
    if (this._enterDir && prevProps.focusedMoment !== this.props.focusedMoment) {
      this._animate(this._enterDir * ENTER_OFFSET, 0.4, 220);
      this._enterDir = 0;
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
    window.clearTimeout(this._swipeEnd);
    this._anim?.cancel();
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
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    window.clearTimeout(this._swipeEnd);
    this._swipeEnd = window.setTimeout(this._onSwipeEnd, GESTURE_END_MS);
    if (this._swipeLocked) return;

    this._swipe += delta;
    if (Math.abs(this._swipe) < SWIPE_THRESHOLD) {
      this._setOffset(-this._swipe * SWIPE_FOLLOW);
      return;
    }
    const dir = Math.sign(this._swipe);
    this._swipeLocked = true;
    this._swipe = 0;
    this._enterDir = dir;
    this.props.onChangeFocusedMoment(moment(this.props.focusedMoment).add(dir, 'month'));
  };

  _onSwipeEnd = () => {
    if (!this._swipeLocked && this._swipe !== 0) {
      this._animate(-this._swipe * SWIPE_FOLLOW, 1, 150);
    }
    this._swipe = 0;
    this._swipeLocked = false;
  };

  _reducedMotion() {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  _setOffset(x: number) {
    const el = this._grid.current;
    if (!el || this._reducedMotion()) return;
    this._anim?.cancel();
    el.style.transform = `translateX(${x}px)`;
  }

  // Slides the grid from offset `x` back to rest; the month itself has already changed.
  _animate(x: number, opacity: number, duration: number) {
    const el = this._grid.current;
    if (!el) return;
    el.style.transform = '';
    this._anim?.cancel();
    if (this._reducedMotion()) return;
    this._anim = el.animate(
      [
        { transform: `translateX(${x}px)`, opacity },
        { transform: 'none', opacity: 1 },
      ],
      { duration, easing: 'cubic-bezier(0.2, 0, 0, 1)' }
    );
  }

  _fadeInEvents() {
    if (this._reducedMotion()) return;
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
