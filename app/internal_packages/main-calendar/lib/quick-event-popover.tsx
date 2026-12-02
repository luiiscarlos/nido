import React from 'react';
import { Actions, Calendar, DatabaseStore, DateUtils, localized } from 'mailspring-exports';
import moment, { Moment } from 'moment';
import { Sparkles } from 'lucide-react';
import {
  calcColor,
  getEditableCalendars,
  showNoEditableCalendarsError,
  createCalendarEvent,
} from './core/calendar-helpers';

interface QuickEventPopoverState {
  start: Moment | null;
  end: Moment | null;
  leftoverText: string | null;
  found: boolean;
  calendar: Calendar | null;
}

/**
 * One phrase with what and when («Café con Ana el viernes a las 9»). A card under the field
 * shows the event that Enter will create, in the first editable calendar; without a day or
 * time there is nothing to create, and an example says how to write one.
 */
export class QuickEventPopover extends React.Component<
  Record<string, unknown>,
  QuickEventPopoverState
> {
  constructor(props) {
    super(props);
    this.state = {
      start: null,
      end: null,
      leftoverText: null,
      found: false,
      calendar: null,
    };
  }

  async componentDidMount() {
    const calendars = await this._editableCalendars();
    this.setState({ calendar: calendars[0] || null });
  }

  async _editableCalendars() {
    const allCalendars = await DatabaseStore.findAll<Calendar>(Calendar);
    const disabledCalendars: string[] = AppEnv.config.get('mailspring.disabledCalendars') || [];
    return getEditableCalendars(allCalendars, disabledCalendars);
  }

  onInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    const { key } = event;
    const { value } = event.target as HTMLInputElement;
    if (value.length > 0 && ['Enter', 'Return'].includes(key)) {
      // This prevents onInputChange from being fired
      event.stopPropagation();
      const parsed = DateUtils.parseDateString(value);
      if (!parsed.found) return;
      this.createEvent(parsed);
      Actions.closePopover();
    }
  };

  onInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    this.setState(DateUtils.parseDateString(event.target.value));
  };

  createEvent = async ({
    leftoverText,
    start,
    end,
  }: {
    leftoverText: string;
    start: Moment;
    end: Moment;
  }) => {
    const editableCals = await this._editableCalendars();
    if (editableCals.length === 0) {
      showNoEditableCalendarsError();
      return;
    }

    await createCalendarEvent({
      summary: leftoverText,
      start: start.toDate(),
      end: end.toDate(),
      isAllDay: false,
      calendarId: editableCals[0].id,
      accountId: editableCals[0].accountId,
    });
  };

  _renderPreview() {
    const { start, end, leftoverText, found, calendar } = this.state;
    if (!found) {
      return (
        <div className="hint">
          {localized('Type what and when:')} <b>{localized('Coffee with Ana on Friday at 9')}</b>
        </div>
      );
    }
    return (
      <>
        <div className="preview-card">
          <span className={`day-pill ${start.isSame(moment(), 'day') ? 'today' : ''}`}>
            <small>{start.format('ddd')}</small>
            <b>{start.format('D')}</b>
          </span>
          <span className="preview-text">
            <span className={`preview-title ${leftoverText ? '' : 'none'}`}>
              {leftoverText || localized('Untitled')}
            </span>
            <span className="preview-meta">
              {calendar && <i style={{ background: calcColor(calendar.id) }} />}
              {`${start.format('dddd, D MMMM')} · ${start.format('LT')}–${end.format('LT')}`}
              {calendar ? ` · ${calendar.name}` : ''}
            </span>
          </span>
        </div>
        <div className="keys">
          <span>
            <kbd>Enter</kbd>
            {localized('create')}
          </span>
          <span>
            <kbd>Esc</kbd>
            {localized('close')}
          </span>
        </div>
      </>
    );
  }

  render() {
    return (
      <div className="quick-event-popover">
        <div className="quick-field">
          <Sparkles size={16} strokeWidth={1.6} aria-hidden="true" />
          <input
            tabIndex={0}
            type="text"
            placeholder={localized('Coffee next Monday at 9AM')}
            aria-label={localized('What and when')}
            onKeyDown={this.onInputKeyDown}
            onChange={this.onInputChange}
          />
        </div>
        <div className="quick-preview" aria-live="polite">
          {this._renderPreview()}
        </div>
      </div>
    );
  }
}
