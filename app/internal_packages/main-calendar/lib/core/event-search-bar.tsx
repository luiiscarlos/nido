import React, { Component } from 'react';
import moment, { Moment } from 'moment-timezone';
import {
  Rx,
  Event,
  Calendar,
  DatabaseStore,
  CalendarDateUtils,
  localized,
  Actions,
} from 'mailspring-exports';
import { RetinaImg, KeyCommandsRegion, BindGlobalCommands } from 'mailspring-component-kit';
import { X } from 'lucide-react';
import {
  EventOccurrence,
  isTimed,
  occurrencesForEvents,
  occurrenceStartUnix,
} from './calendar-data-source';
import { calcColor } from './calendar-helpers';
import { Disposable } from 'rx-core';

const DISABLED_CALENDARS = 'mailspring.disabledCalendars';
const MAX_EVENTS = 50;
const MAX_ROWS = 50;

interface EventSearchBarProps {
  calendars: Calendar[];
  onMatchesChange: (matches: EventOccurrence[] | null) => void;
}

interface EventSearchBarState {
  query: string;
  matches: EventOccurrence[] | null;
  open: boolean;
  selected: number;
  disabledCalendars: string[];
  focused: boolean;
  loading: boolean;
}

/** Upcoming first by date, then the past, most recent first. */
function orderMatches(matches: EventOccurrence[]) {
  const today = moment().startOf('day').unix();
  const byStart = [...matches].sort((a, b) => occurrenceStartUnix(a) - occurrenceStartUnix(b));
  const upcoming = byStart.filter((m) => occurrenceStartUnix(m) >= today);
  const past = byStart.filter((m) => occurrenceStartUnix(m) < today).reverse();
  return [...upcoming, ...past].slice(0, MAX_ROWS);
}

function groupLabel(start: Moment) {
  const thisWeek = moment().startOf('week');
  if (start.isBefore(moment().startOf('day'))) return localized('Earlier');
  if (start.isSame(thisWeek, 'week')) return localized('This week');
  if (start.isSame(moment(thisWeek).add(1, 'week'), 'week')) return localized('Next week');
  const weekStart = moment(start).startOf('week');
  return localized(
    'Week of %@',
    weekStart.format(weekStart.isSame(moment(), 'year') ? 'D MMM' : 'D MMM YYYY')
  );
}

function highlight(text: string, query: string) {
  const i = text.toLowerCase().indexOf(query.toLowerCase());
  if (i < 0 || !query) return text;
  return (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + query.length)}</mark>
      {text.slice(i + query.length)}
    </>
  );
}

/**
 * Event search with a list of results under the field. The calendar keeps the matches lit and
 * dims the rest; typing never moves the calendar or opens anything, so the focus stays in the
 * field. ↑ ↓ move through the list, Enter or a click goes to the event and closes the list.
 */
export class EventSearchBar extends Component<EventSearchBarProps, EventSearchBarState> {
  static displayName = 'EventSearchBar';

  private _searchTimeout: ReturnType<typeof setTimeout> | null = null;
  private _inputRef = React.createRef<HTMLInputElement>();
  private _listRef = React.createRef<HTMLUListElement>();
  private _disposable?: Disposable;

  constructor(props: EventSearchBarProps) {
    super(props);
    this.state = {
      query: '',
      matches: null,
      open: false,
      selected: 0,
      disabledCalendars: AppEnv.config.get(DISABLED_CALENDARS) || [],
      focused: false,
      loading: false,
    };
  }

  componentDidMount() {
    this._disposable = Rx.Observable.fromConfig<string[] | undefined>(DISABLED_CALENDARS).subscribe(
      (disabledCalendars) => {
        this.setState({ disabledCalendars: disabledCalendars || [] });
      }
    );
  }

  componentDidUpdate(prevProps: EventSearchBarProps, prevState: EventSearchBarState) {
    if (prevState.selected !== this.state.selected) {
      const row = this._listRef.current?.querySelector('[aria-selected="true"]');
      (row as any)?.scrollIntoViewIfNeeded?.(false);
    }
  }

  componentWillUnmount() {
    if (this._searchTimeout) {
      clearTimeout(this._searchTimeout);
    }
    this._disposable?.dispose();
  }

  _setMatches(matches: EventOccurrence[] | null) {
    this.setState({ matches, selected: 0, loading: false });
    this.props.onMatchesChange(matches);
  }

  _onInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const query = e.target.value;
    this.setState({ query, open: true });
    if (this._searchTimeout) {
      clearTimeout(this._searchTimeout);
    }
    if (query.trim().length <= 1) {
      this._setMatches(null);
      return;
    }
    this.setState({ loading: true });
    this._searchTimeout = setTimeout(() => this._performSearch(query), 300);
  };

  _performSearch = async (query: string) => {
    const { disabledCalendars } = this.state;
    try {
      let dbQuery = DatabaseStore.findAll<Event>(Event).distinct();
      if (disabledCalendars.length > 0) {
        dbQuery = dbQuery.where(Event.attributes.calendarId.notIn(disabledCalendars));
      }
      const events = await dbQuery.search(query).limit(MAX_EVENTS);
      if (query !== this.state.query) return;

      const matches = occurrencesForEvents(events, {
        startUnix: moment().add(-2, 'years').unix(),
        endUnix: moment().add(2, 'years').unix(),
      });
      this._setMatches(orderMatches(matches));
    } catch (error) {
      console.error('Event search error:', error);
      this._setMatches([]);
    }
  };

  _pick(index: number) {
    const event = this.state.matches?.[index];
    if (!event) return;
    this.setState({ open: false, selected: index });
    Actions.focusCalendarEvent({ id: event.id, start: occurrenceStartUnix(event) });
  }

  _onClear = () => {
    if (this._searchTimeout) {
      clearTimeout(this._searchTimeout);
    }
    this.setState({ query: '', open: false });
    this._setMatches(null);
    this._inputRef.current?.focus();
  };

  _focusSearch = () => {
    this._inputRef.current?.focus();
    this._inputRef.current?.select();
  };

  _isListOpen() {
    const { open, matches, focused } = this.state;
    return open && focused && matches !== null;
  }

  _onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const { matches, selected } = this.state;
    const count = matches ? matches.length : 0;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!count) return;
      e.preventDefault();
      if (!this._isListOpen()) {
        this.setState({ open: true });
        return;
      }
      const delta = e.key === 'ArrowDown' ? 1 : -1;
      this.setState({ selected: (selected + delta + count) % count });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (this._isListOpen()) {
        this._pick(selected);
      } else if (count) {
        this.setState({ open: true });
      }
    } else if (e.key === 'Escape') {
      // In steps: close the list, then clear, then leave the field.
      e.preventDefault();
      if (this._isListOpen()) {
        this.setState({ open: false });
      } else if (this.state.query) {
        this._onClear();
      } else {
        e.currentTarget.blur();
      }
    }
  };

  _renderTail() {
    const { matches } = this.state;
    if (!matches) return null;
    return (
      <>
        <span className={`search-count ${matches.length ? '' : 'none'}`}>
          {matches.length ? matches.length : localized('No results')}
        </span>
        <button
          className="btn search-accessory-btn"
          aria-label={localized('Clear search')}
          title={localized('Clear search')}
          onClick={this._onClear}
        >
          <X size={14} strokeWidth={1.6} aria-hidden="true" />
        </button>
      </>
    );
  }

  _renderRow(event: EventOccurrence, index: number) {
    const { selected, query } = this.state;
    const calendar = this.props.calendars.find((c) => c.id === event.calendarId);
    const day = moment(CalendarDateUtils.dayStartUnix(event.startDate) * 1000);
    const when = isTimed(event)
      ? `${moment(event.start * 1000).format('LT')}–${moment(event.end * 1000).format('LT')}`
      : localized('All day');
    return (
      <li
        key={event.id}
        id={`event-search-option-${index}`}
        role="option"
        aria-selected={index === selected}
        className="event-search-option"
        onMouseMove={() => index !== selected && this.setState({ selected: index })}
        onClick={() => this._pick(index)}
      >
        <span className={`day-pill ${day.isSame(moment(), 'day') ? 'today' : ''}`}>
          <small>{day.format('ddd')}</small>
          <b>{day.format('D')}</b>
        </span>
        <span className="option-text">
          <span className="option-title">{highlight(event.title, query.trim())}</span>
          <span className="option-meta">
            <i style={{ background: calcColor(event.calendarId) }} />
            {day.isSame(moment(), 'year') ? when : `${day.format('YYYY')} · ${when}`}
            {calendar ? ` · ${calendar.name}` : ''}
          </span>
        </span>
      </li>
    );
  }

  _renderList() {
    const { matches, query } = this.state;
    if (!this._isListOpen()) return null;
    if (!matches.length) {
      return (
        <div className="event-search-results">
          <div className="empty">{localized('No events match “%@”', query.trim())}</div>
        </div>
      );
    }
    let lastGroup = null;
    const rows: React.ReactNode[] = [];
    matches.forEach((m, i) => {
      const group = groupLabel(moment(CalendarDateUtils.dayStartUnix(m.startDate) * 1000));
      if (group !== lastGroup) {
        rows.push(
          <li key={`g-${i}`} role="presentation" className="group">
            {group}
          </li>
        );
        lastGroup = group;
      }
      rows.push(this._renderRow(m, i));
    });
    return (
      // Keep the focus in the field when the list is clicked.
      <div className="event-search-results" onMouseDown={(e) => e.preventDefault()}>
        <ul
          ref={this._listRef}
          id="event-search-listbox"
          role="listbox"
          aria-label={localized('Results')}
        >
          {rows}
        </ul>
        <div className="foot">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd>
            {localized('move')}
          </span>
          <span>
            <kbd>Enter</kbd>
            {localized('open')}
          </span>
          <span>
            <kbd>Esc</kbd>
            {localized('close')}
          </span>
        </div>
      </div>
    );
  }

  render() {
    const { query, focused, loading, selected } = this.state;
    const listOpen = this._isListOpen() && this.state.matches.length > 0;

    return (
      <BindGlobalCommands commands={{ 'core:focus-search': this._focusSearch }}>
        <KeyCommandsRegion className={`event-search-bar ${focused ? 'focused' : ''}`} tabIndex={-1}>
          {loading ? (
            <RetinaImg
              className="search-accessory search loading"
              name="inline-loading-spinner.gif"
              mode={RetinaImg.Mode.ContentPreserve}
            />
          ) : (
            <RetinaImg
              className="search-accessory search"
              name="searchloupe.png"
              mode={RetinaImg.Mode.ContentDark}
              onClick={() => this._inputRef.current?.focus()}
            />
          )}
          <input
            ref={this._inputRef}
            type="text"
            className="event-search-input"
            placeholder={localized('Search events')}
            aria-label={localized('Search events')}
            role="combobox"
            aria-autocomplete="list"
            aria-controls="event-search-listbox"
            aria-expanded={listOpen}
            aria-activedescendant={listOpen ? `event-search-option-${selected}` : undefined}
            value={query}
            onChange={this._onInputChange}
            onFocus={() => this.setState({ focused: true, open: true })}
            onBlur={() => this.setState({ focused: false })}
            onKeyDown={this._onKeyDown}
          />
          <span aria-live="polite" className="search-tail">
            {this._renderTail()}
          </span>
          {this._renderList()}
        </KeyCommandsRegion>
      </BindGlobalCommands>
    );
  }
}
