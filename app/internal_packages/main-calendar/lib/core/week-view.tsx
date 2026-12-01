/* eslint react/jsx-no-bind: 0 */
import moment, { Moment } from 'moment-timezone';
import classnames from 'classnames';
import React from 'react';
import { ScrollRegion, InjectedComponentSet } from 'mailspring-component-kit';
import { EventOccurrence } from './calendar-data-source';
import { centerGridScroll } from './calendar-helpers';
import { EventGridBackground } from './event-grid-background';
import { WeekViewEventColumn } from './week-view-event-column';
import { WeekViewAllDayEvents } from './week-view-all-day-events';
import { CalendarEventContainer } from './calendar-event-container';
import { CurrentTimeIndicator } from './current-time-indicator';
import { Disposable } from 'rx-core';
import { DAY_HEADING_HEIGHT } from './calendar-constants';
import { DayChip, dayMark } from './day-chip';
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
import { SwipePager } from './swipe-pager';

const BUFFER_DAYS = 7; // in each direction
const DAYS_IN_VIEW = 7;
const MIN_INTERVAL_HEIGHT = 21;
const DAY_PORTION_SHOWN_VERTICALLY = 11 / 24;

export class WeekView extends React.Component<
  MailspringCalendarViewProps,
  { intervalHeight: number; events: EventOccurrence[] }
> {
  static displayName = 'WeekView';

  _mounted = false;
  _pendingInitialCenter = false;
  _scrollbar = React.createRef<any>();
  _sub?: Disposable;

  _legendWrapEl = React.createRef<HTMLDivElement>();
  _calendarWrapEl = React.createRef<HTMLDivElement>();
  _gridScrollRegion = React.createRef<ScrollRegion>();
  // The headings and the grid slide together; the hours legend stays put.
  _pager = new SwipePager(
    () => Array.from(this._calendarWrapEl.current?.children || []) as HTMLElement[],
    (dir) => this.props.onChangeFocusedMoment(moment(this.props.focusedMoment).add(dir, 'week'))
  );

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

    // Shift ourselves right by a week because we preload 7 days on either side
    const wrap = this._calendarWrapEl.current;
    wrap.scrollLeft += wrap.clientWidth;

    this.updateSubscription();
    this._setIntervalHeight();
  }

  componentDidUpdate(prevProps: MailspringCalendarViewProps) {
    if (prevProps.focusedMoment !== this.props.focusedMoment) {
      this._pager.enterIfPending();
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
        startUnix: bufferedStart.unix(),
        endUnix: bufferedEnd.unix(),
      })
      .subscribe((state) => {
        this.setState(state);
      });
  }

  _calculateMomentRange() {
    const { focusedMoment } = this.props;

    // NOTE: Since we initialize a new time from one of the properties of
    // the props.focusedMoment, we need to check for the timezone!
    //
    // Other relative operations (like adding or subtracting time) are
    // independent of a timezone.
    const tz = focusedMoment.tz();
    const start = (tz ? moment.tz([focusedMoment.year()], tz) : moment([focusedMoment.year()]))
      .weekday(0)
      .week(focusedMoment.week());

    const end = start.clone().add(DAYS_IN_VIEW, 'days').subtract(1, 'millisecond');

    return {
      visibleStart: start,
      visibleEnd: end,

      bufferedStart: start.clone().subtract(BUFFER_DAYS, 'days'),
      bufferedEnd: moment(end).add(BUFFER_DAYS, 'days').subtract(1, 'millisecond'),
    };
  }

  // A heading opens its day in the day view.
  _renderDateLabel = (day: Moment, idx: number) => {
    const className = classnames('day-label-wrap', {
      'is-week-start': idx % DAYS_IN_VIEW === 0,
    });
    return (
      <div className={className} key={idx}>
        <DayChip
          day={day}
          today={this._isToday(day)}
          mark={dayMark(this.state.events, day)}
          onClick={this.props.onOpenDay}
        />
      </div>
    );
  };

  _isToday(day) {
    const todayYear = this._now().year();
    const todayDayOfYear = this._now().dayOfYear();

    return todayDayOfYear === day.dayOfYear() && todayYear === day.year();
  }

  _daysInView() {
    const { bufferedStart } = this._calculateMomentRange();
    const days: Moment[] = [];
    for (let i = 0; i < DAYS_IN_VIEW + BUFFER_DAYS * 2; i++) {
      // moment::weekday is locale aware since some weeks start on diff
      // days. See http://momentjs.com/docs/#/get-set/weekday/
      days.push(moment(bufferedStart).weekday(i));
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

  // Only sideways gestures turn the week; vertical ones scroll the hours.
  _onWheel = (e: React.WheelEvent) => {
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) this._pager.onWheel(e.deltaX);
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
    const events = getEventsWithDragPreview(this.state.events, this.props.dragState);
    const eventsByDay = eventsGroupedByDay(events, days);
    const dayEnds = exclusiveDayEnds(days);
    const todayColumnIdx = days.findIndex((d) => this._isToday(d));
    const totalHeight = TICKS_PER_DAY * this.state.intervalHeight;

    const range = this._calculateMomentRange();

    const allDayOverlap = overlapForEvents(eventsByDay.allDay);
    // At least one all-day row, even empty, so the grid starts at the same height in the day
    // and week views whatever all-day events each one holds.
    const allDayRows = eventsByDay.allDay.length ? maxConcurrentEvents(allDayOverlap) : 1;
    const allDayBarHeight = allDayRows * MIN_INTERVAL_HEIGHT + 1;

    return (
      <div className="calendar-view week-view">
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

            <div className="calendar-area-wrap" ref={this._calendarWrapEl} onWheel={this._onWheel}>
              <div className="week-header" style={{ width: `${this._bufferRatio() * 100}%` }}>
                <div className="date-labels">{days.map(this._renderDateLabel)}</div>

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
                      todayColumnIdx > BUFFER_DAYS && todayColumnIdx <= BUFFER_DAYS + DAYS_IN_VIEW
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
