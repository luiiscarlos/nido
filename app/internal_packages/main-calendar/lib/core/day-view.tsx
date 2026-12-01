/* eslint react/jsx-no-bind: 0 */
import moment, { Moment } from 'moment-timezone';
import React from 'react';
import { ScrollRegion, InjectedComponentSet } from 'mailspring-component-kit';
import { EventOccurrence, occurrenceStartUnix, occurrenceEndUnix } from './calendar-data-source';
import { centerGridScroll } from './calendar-helpers';
import { EventGridBackground } from './event-grid-background';
import { WeekViewEventColumn } from './week-view-event-column';
import { WeekViewAllDayEvents } from './week-view-all-day-events';
import { CalendarEventContainer } from './calendar-event-container';
import { CurrentTimeIndicator } from './current-time-indicator';
import { Disposable } from 'rx-core';
import { DayStrip, STRIP_DAYS } from './day-strip';
import { DAY_HEADING_HEIGHT } from './calendar-constants';
import {
  overlapForEvents,
  maxConcurrentEvents,
  eventsGroupedByDay,
  exclusiveDayEnds,
  TICKS_PER_DAY,
  tickGenerator,
} from './week-view-helpers';
import { MailspringCalendarViewProps } from './mailspring-calendar';
import { getEventsWithDragPreview } from './calendar-drag-utils';

// One day drawn on each side, so the grid scrolls sideways to the next day and snaps to it.
const BUFFER_DAYS = 1;
const DAYS_IN_VIEW = 1;
const MIN_INTERVAL_HEIGHT = 21;
const DAY_PORTION_SHOWN_VERTICALLY = 11 / 24;

export class DayView extends React.Component<
  MailspringCalendarViewProps,
  { intervalHeight: number; events: EventOccurrence[] }
> {
  static displayName = 'DayView';

  _waitingForShift = 0;
  _settleTimer?: ReturnType<typeof setTimeout>;
  _mounted = false;
  _pendingInitialCenter = false;
  _scrollbar = React.createRef<any>();
  _sub?: Disposable;

  _legendWrapEl = React.createRef<HTMLDivElement>();
  _calendarWrapEl = React.createRef<HTMLDivElement>();
  _gridScrollRegion = React.createRef<ScrollRegion>();

  constructor(props) {
    super(props);
    this.state = {
      events: [],
      intervalHeight: MIN_INTERVAL_HEIGHT,
    };
  }

  componentDidMount() {
    this._mounted = true;
    // Center after _setIntervalHeight finalizes the grid height (below); centering now
    // uses a too-short scrollHeight and pushes edge-of-day events off-screen.
    this._pendingInitialCenter = true;

    // Shift ourselves right by BUFFER_DAYS to show the focused day (not the buffer).
    // clientWidth equals the visible viewport (1 day), so scrolling by clientWidth
    // skips past the 1 buffer day on the left, matching WeekView's approach.
    const wrap = this._calendarWrapEl.current;
    wrap.scrollLeft += wrap.clientWidth;

    this.updateSubscription();
    this._setIntervalHeight();
  }

  componentDidUpdate(prevProps: MailspringCalendarViewProps) {
    if (this._waitingForShift) {
      const wrap = this._calendarWrapEl.current;
      wrap.scrollLeft += this._waitingForShift;
      this._waitingForShift = 0;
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
    clearTimeout(this._settleTimer);
    this._sub && this._sub.dispose();
  }

  // Indirection for testing purposes
  _now() {
    return moment();
  }

  updateSubscription() {
    const { bufferedStart, bufferedEnd } = this._calculateMomentRange();

    this._sub && this._sub.dispose();
    this._sub = this.props.dataSource
      .buildObservable({
        disabledCalendars: this.props.disabledCalendars,
        // Wide enough for the strip's event indicators.
        startUnix: moment(bufferedStart).subtract(STRIP_DAYS, 'days').unix(),
        endUnix: moment(bufferedEnd).add(STRIP_DAYS, 'days').unix(),
      })
      .subscribe((state) => {
        this.setState(state);
      });
  }

  _calculateMomentRange() {
    const { focusedMoment } = this.props;

    // NOTE: Since we initialize a new time from one of the properties of
    // the props.focusedMoment, we need to check for the timezone!
    const tz = focusedMoment.tz();
    const start = tz
      ? moment.tz([focusedMoment.year(), focusedMoment.month(), focusedMoment.date()], tz)
      : moment([focusedMoment.year(), focusedMoment.month(), focusedMoment.date()]);

    const end = start.clone().add(DAYS_IN_VIEW, 'days').subtract(1, 'millisecond');

    return {
      visibleStart: start,
      visibleEnd: end,

      bufferedStart: start.clone().subtract(BUFFER_DAYS, 'days'),
      bufferedEnd: moment(end).add(BUFFER_DAYS, 'days').subtract(1, 'millisecond'),
    };
  }

  _isToday(day) {
    const todayYear = this._now().year();
    const todayDayOfYear = this._now().dayOfYear();

    return todayDayOfYear === day.dayOfYear() && todayYear === day.year();
  }

  _daysInView() {
    const { bufferedStart } = this._calculateMomentRange();
    const days: Moment[] = [];
    for (let i = 0; i < DAYS_IN_VIEW + BUFFER_DAYS * 2; i++) {
      // NOTE: Unlike WeekView which uses moment::weekday(i) for locale-aware week
      // alignment, DayView simply adds consecutive days since we're not aligning
      // to week boundaries. This is intentional for day-by-day navigation.
      days.push(moment(bufferedStart).add(i, 'days'));
    }
    return days;
  }

  _centerScrollRegion() {
    centerGridScroll(this._gridScrollRegion.current.viewportEl, this.props.selectedEvents?.[0]);
  }

  _setIntervalHeight = () => {
    if (!this._mounted) {
      return;
    }
    const viewportHeight = this._gridScrollRegion.current.viewportEl.clientHeight;
    this._legendWrapEl.current.style.height = `${viewportHeight}px`;

    this.setState(
      {
        intervalHeight: Math.max(
          viewportHeight / (TICKS_PER_DAY * DAY_PORTION_SHOWN_VERTICALLY),
          MIN_INTERVAL_HEIGHT
        ),
      },
      () => {
        // Resize also calls this; only the initial mount should reposition the scroll.
        if (this._pendingInitialCenter) {
          this._pendingInitialCenter = false;
          this._centerScrollRegion();
        }
      }
    );
  };

  // Once a sideways scroll settles on a neighbouring day, that day becomes the focused one and
  // the scroll shifts back to the middle (componentDidUpdate applies _waitingForShift).
  _onScrollCalendarArea = (_event: React.UIEvent) => {
    clearTimeout(this._settleTimer);
    this._settleTimer = setTimeout(this._onScrollSettled, 150);
  };

  _onScrollSettled = () => {
    const wrap = this._calendarWrapEl.current;
    if (!wrap || !this._mounted) return;
    const days = Math.round(wrap.scrollLeft / wrap.clientWidth) - BUFFER_DAYS;
    if (!days) return;
    this._waitingForShift = -days * wrap.clientWidth;
    this.props.onChangeFocusedMoment(moment(this.props.focusedMoment).add(days, 'days'));
  };

  _renderEventGridLabels() {
    const labels = [];
    for (const { time, y } of tickGenerator('major', this.state.intervalHeight)) {
      labels.push(
        <span className="legend-text" key={y} style={{ top: y === 0 ? y : y - 8 }}>
          {time.format('LT')}
        </span>
      );
    }
    return labels.slice(0, labels.length - 1);
  }

  _bufferRatio() {
    return (BUFFER_DAYS * 2 + DAYS_IN_VIEW) / DAYS_IN_VIEW;
  }

  render() {
    const days = this._daysInView();
    const range = this._calculateMomentRange();
    // The subscription spans the strip's days too; the grid takes only its own.
    const rangeStart = range.bufferedStart.unix();
    const rangeEnd = range.bufferedEnd.unix();
    const dayEvents = this.state.events.filter(
      (e) => occurrenceStartUnix(e) <= rangeEnd && occurrenceEndUnix(e) > rangeStart
    );
    const events = getEventsWithDragPreview(dayEvents, this.props.dragState);
    const eventsByDay = eventsGroupedByDay(events, days);
    const dayEnds = exclusiveDayEnds(days);
    const todayColumnIdx = days.findIndex((d) => this._isToday(d));
    const totalHeight = TICKS_PER_DAY * this.state.intervalHeight;

    const allDayOverlap = overlapForEvents(eventsByDay.allDay);
    // At least one all-day row, even empty, so the grid starts at the same height in the day
    // and week views whatever all-day events each one holds.
    const allDayRows = eventsByDay.allDay.length ? maxConcurrentEvents(allDayOverlap) : 1;
    const allDayBarHeight = allDayRows * MIN_INTERVAL_HEIGHT + 1;

    return (
      <div className="calendar-view week-view day-view">
        <CalendarEventContainer
          onCalendarMouseUp={this.props.onCalendarMouseUp}
          onCalendarMouseDown={this.props.onCalendarMouseDown}
          onCalendarMouseMove={this.props.onCalendarMouseMove}
          onCalendarClick={this.props.onCalendarClick}
          onCalendarDoubleClick={this.props.onCalendarDoubleClick}
        >
          <div className="top-banner">
            {/* Role follows pattern: Calendar:{ViewName}:Banner (cf. WeekView's Calendar:Week:Banner) */}
            <InjectedComponentSet matching={{ role: 'Calendar:Day:Banner' }} direction="row" />
          </div>

          <div className="calendar-body-wrap">
            <div className="calendar-legend">
              <div
                className="date-label-legend"
                style={{ height: allDayBarHeight + DAY_HEADING_HEIGHT + 1 }}
              >
                <span className="legend-text">All Day</span>
              </div>
              <div className="event-grid-legend-wrap" ref={this._legendWrapEl}>
                <div className="event-grid-legend" style={{ height: totalHeight }}>
                  {this._renderEventGridLabels()}
                </div>
              </div>
            </div>

            <div
              className="calendar-area-wrap"
              ref={this._calendarWrapEl}
              onScroll={this._onScrollCalendarArea}
            >
              <div className="week-header" style={{ width: `${this._bufferRatio() * 100}%` }}>
                {/* In the week view's headings slot, so switching views moves nothing. */}
                <DayStrip
                  focusedMoment={this.props.focusedMoment}
                  events={this.state.events}
                  isToday={(day) => this._isToday(day)}
                  onPick={this.props.onChangeFocusedMoment}
                />
                {/* Snap points for the grid's sideways scroll, one per drawn day. Keyed by
                    position: Chrome re-snaps to the same element after a re-render, so a
                    date key would carry the scroll along with the day that moved. */}
                <div className="day-snaps">
                  {days.map((_day, i) => (
                    <span key={i} />
                  ))}
                </div>
                <WeekViewAllDayEvents
                  minorDim={MIN_INTERVAL_HEIGHT}
                  height={allDayBarHeight}
                  start={range.bufferedStart.unix()}
                  end={range.bufferedEnd.unix()}
                  allDayEvents={eventsByDay.allDay}
                  allDayOverlap={allDayOverlap}
                  focusedEvent={this.props.focusedEvent}
                  selectedEvents={this.props.selectedEvents}
                  onEventClick={this.props.onEventClick}
                  onEventDoubleClick={this.props.onEventDoubleClick}
                  onEventFocused={this.props.onEventFocused}
                  dragState={this.props.dragState}
                  onEventDragStart={this.props.onEventDragStart}
                  readOnlyCalendarIds={this.props.readOnlyCalendarIds}
                />
              </div>
              <ScrollRegion
                className="event-grid-wrap"
                ref={this._gridScrollRegion}
                scrollbarRef={this._scrollbar}
                onScroll={(event) =>
                  (this._legendWrapEl.current.scrollTop = event.target.scrollTop)
                }
                onViewportResize={this._setIntervalHeight}
                style={{ width: `${this._bufferRatio() * 100}%` }}
              >
                <div className="event-grid" style={{ height: totalHeight }}>
                  {days.map((day, dayIdx) => (
                    <WeekViewEventColumn
                      day={day}
                      dayEnd={dayEnds[dayIdx]}
                      key={day.valueOf()}
                      events={eventsByDay[day.unix()]}
                      focusedEvent={this.props.focusedEvent}
                      selectedEvents={this.props.selectedEvents}
                      onEventClick={this.props.onEventClick}
                      onEventDoubleClick={this.props.onEventDoubleClick}
                      onEventFocused={this.props.onEventFocused}
                      dragState={this.props.dragState}
                      onEventDragStart={this.props.onEventDragStart}
                      readOnlyCalendarIds={this.props.readOnlyCalendarIds}
                    />
                  ))}
                  <CurrentTimeIndicator
                    visible={
                      todayColumnIdx >= BUFFER_DAYS && todayColumnIdx < BUFFER_DAYS + DAYS_IN_VIEW
                    }
                    gridHeight={totalHeight}
                    numColumns={BUFFER_DAYS * 2 + DAYS_IN_VIEW}
                    todayColumnIdx={todayColumnIdx}
                  />
                  <EventGridBackground
                    height={totalHeight}
                    intervalHeight={this.state.intervalHeight}
                    numColumns={BUFFER_DAYS * 2 + DAYS_IN_VIEW}
                  />
                </div>
              </ScrollRegion>
            </div>
            <ScrollRegion.Scrollbar
              ref={this._scrollbar}
              getScrollRegion={() => this._gridScrollRegion.current}
            />
          </div>
        </CalendarEventContainer>
      </div>
    );
  }
}
