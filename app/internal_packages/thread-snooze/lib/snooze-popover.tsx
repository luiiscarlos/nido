import React, { Component } from 'react';
import moment, { Moment } from 'moment';
import { CalendarDays, CalendarRange, Clock, LucideIcon, Moon, Sofa, Sunrise } from 'lucide-react';
import { localized, DateUtils, Actions, Thread } from 'mailspring-exports';
import { DateInput } from 'mailspring-component-kit';
import * as SnoozeActions from './snooze-actions';

const { DATE_FORMAT_LONG } = DateUtils;

const SnoozeOptions: { label: string; date: () => Moment; Icon: LucideIcon }[] = [
  { label: localized('Later Today'), date: DateUtils.laterToday, Icon: Clock },
  { label: localized('Tonight'), date: DateUtils.tonight, Icon: Moon },
  { label: localized('Tomorrow'), date: DateUtils.tomorrow, Icon: Sunrise },
  { label: localized('This Weekend'), date: DateUtils.thisWeekend, Icon: Sofa },
  { label: localized('Next Week'), date: DateUtils.nextWeek, Icon: CalendarDays },
  { label: localized('Next Month'), date: DateUtils.nextMonth, Icon: CalendarRange },
];

// Under each option: the time today, weekday and time within the week, else month and day.
// DateUtils.shortTimeString is for past dates and would give any future date a weekday.
export function shortSnoozeDate(date: Moment, now: Moment = moment()) {
  const time = DateUtils.getTimeFormat({ upperCase: true });
  if (date.isSame(now, 'day')) return date.format(time);
  if (date.diff(now.clone().startOf('day'), 'days') < 7) return date.format(`ddd ${time}`);
  return date.format('MMM D');
}

class SnoozePopover extends Component<{
  threads: Thread[];
  swipeCallback: (didSnooze: boolean) => void;
}> {
  static displayName = 'SnoozePopover';

  static defaultProps = {
    swipeCallback: () => {},
  };

  didSnooze = false;

  componentWillUnmount() {
    this.props.swipeCallback(this.didSnooze);
  }

  onSnooze(date: Moment, itemLabel: string) {
    const utcDate = date.utc();
    const formatted = DateUtils.format(utcDate);
    SnoozeActions.snoozeThreads(this.props.threads, formatted, itemLabel);
    this.didSnooze = true;
    Actions.closePopover();

    // if we're looking at a thread, go back to the main view.
    // has no effect otherwise.
    Actions.popSheet();
  }

  onSelectCustomDate = (date: Moment | null, inputValue: string) => {
    if (date) {
      this.onSnooze(date, 'Custom');
    } else {
      AppEnv.showErrorDialog(localized(`Sorry, we can't parse %@ as a valid date.`, inputValue));
    }
  };

  render() {
    return (
      <div className="snooze-popover" tabIndex={-1}>
        <div className="snooze-heading">{localized('Snooze')}</div>
        <div className="snooze-grid">
          {SnoozeOptions.map(({ label, date: dateFor, Icon }) => {
            const date = dateFor();
            return (
              <button
                key={label}
                className="snooze-item"
                onClick={() => this.onSnooze(date, label)}
              >
                <Icon size={18} strokeWidth={1.6} aria-hidden="true" />
                <span className="snooze-item-label">{label}</span>
                <span className="snooze-item-date">{shortSnoozeDate(date.clone())}</span>
              </button>
            );
          })}
        </div>
        <DateInput
          className="snooze-input"
          dateFormat={DATE_FORMAT_LONG}
          onDateSubmitted={this.onSelectCustomDate}
        />
      </div>
    );
  }
}

export default SnoozePopover;
