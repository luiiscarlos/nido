import React from 'react';
import moment, { Moment } from 'moment-timezone';
import { EventOccurrence } from './calendar-data-source';
import { DayChip, dayMark } from './day-chip';

/** Days drawn on each side of the focused one; the day view loads their events too. */
export const STRIP_DAYS = 21;
const VISIBLE_DAYS = 7;

interface DayStripProps {
  focusedMoment: Moment;
  events: EventOccurrence[];
  isToday: (day: Moment) => boolean;
  onPick: (day: Moment) => void;
}

/**
 * The day view's row of day headings, the focused day in the middle of seven. Scrolling it
 * sideways (trackpad, or the wheel) only browses; the day changes on a click, and then the row
 * glides to centre the new day.
 */
export class DayStrip extends React.Component<DayStripProps> {
  static displayName = 'DayStrip';

  _el = React.createRef<HTMLDivElement>();

  componentDidMount() {
    this._center('auto');
  }

  componentDidUpdate(prevProps: DayStripProps) {
    const shift = moment(this.props.focusedMoment)
      .startOf('day')
      .diff(moment(prevProps.focusedMoment).startOf('day'), 'days');
    if (!shift) return;
    // The row is rebuilt around the new day: hold it where it was before this paint, then glide.
    const el = this._el.current;
    if (el) el.scrollLeft -= shift * this._dayWidth();
    this._center('smooth');
  }

  _dayWidth() {
    return (this._el.current?.clientWidth || 0) / VISIBLE_DAYS;
  }

  _center(behavior: ScrollBehavior) {
    const left = (STRIP_DAYS - Math.floor(VISIBLE_DAYS / 2)) * this._dayWidth();
    this._el.current?.scrollTo({ left, behavior });
  }

  _onWheel = (e: React.WheelEvent) => {
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && this._el.current) {
      this._el.current.scrollLeft += e.deltaY;
    }
  };

  render() {
    const { focusedMoment, events, isToday, onPick } = this.props;
    const first = moment(focusedMoment).startOf('day').subtract(STRIP_DAYS, 'days');
    const days = Array.from({ length: STRIP_DAYS * 2 + 1 }, (_, i) => moment(first).add(i, 'days'));
    return (
      <div className="date-labels day-strip" ref={this._el} onWheel={this._onWheel}>
        {days.map((day, i) => (
          <div className="day-label-wrap" key={day.valueOf()}>
            <DayChip
              day={day}
              today={isToday(day)}
              selected={i === STRIP_DAYS}
              mark={dayMark(events, day)}
              onClick={onPick}
            />
          </div>
        ))}
      </div>
    );
  }
}
