import React, { Component } from 'react';
import moment from 'moment-timezone';
import { Rx, Event, DatabaseStore, localized, Actions } from 'mailspring-exports';
import { RetinaImg, KeyCommandsRegion, BindGlobalCommands } from 'mailspring-component-kit';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { EventOccurrence, occurrencesForEvents, occurrenceStartUnix } from './calendar-data-source';
import { Disposable } from 'rx-core';

const DISABLED_CALENDARS = 'mailspring.disabledCalendars';
const MAX_EVENTS = 50;

interface EventSearchBarProps {
  onMatchesChange: (matches: EventOccurrence[] | null) => void;
}

interface EventSearchBarState {
  query: string;
  matches: EventOccurrence[] | null;
  index: number;
  disabledCalendars: string[];
  focused: boolean;
  loading: boolean;
}

/**
 * Finds events in place, like find-in-page: the calendar keeps the matches lit and dims the
 * rest, the field counts them, and Enter / Shift+Enter step through them, moving the calendar
 * to each one. Nothing opens over the calendar.
 */
export class EventSearchBar extends Component<EventSearchBarProps, EventSearchBarState> {
  static displayName = 'EventSearchBar';

  private _searchTimeout: ReturnType<typeof setTimeout> | null = null;
  private _inputRef = React.createRef<HTMLInputElement>();
  private _disposable?: Disposable;
  private _jumped = false;

  constructor(props: EventSearchBarProps) {
    super(props);
    this.state = {
      query: '',
      matches: null,
      index: 0,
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

  componentWillUnmount() {
    if (this._searchTimeout) {
      clearTimeout(this._searchTimeout);
    }
    this._disposable?.dispose();
  }

  _setMatches(matches: EventOccurrence[] | null, index = 0) {
    this._jumped = false;
    this.setState({ matches, index, loading: false });
    this.props.onMatchesChange(matches);
  }

  _onInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const query = e.target.value;
    this.setState({ query });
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
      }).sort((a, b) => occurrenceStartUnix(a) - occurrenceStartUnix(b));

      // Start at the next one from now, as find-in-page starts at the caret.
      const now = moment().unix();
      const upcoming = matches.findIndex((m) => occurrenceStartUnix(m) >= now);
      const index = upcoming === -1 ? Math.max(matches.length - 1, 0) : upcoming;
      // No jump while typing: revealing an event opens its popover, which takes the focus.
      this._setMatches(matches, index);
    } catch (error) {
      console.error('Event search error:', error);
      this._setMatches([]);
    }
  };

  _goTo(event: EventOccurrence) {
    Actions.focusCalendarEvent({ id: event.id, start: occurrenceStartUnix(event) });
  }

  _step = (delta: number) => {
    const { matches, index } = this.state;
    if (!matches || !matches.length) return;
    // The first step shows the match the count already points at.
    const next = this._jumped ? (index + delta + matches.length) % matches.length : index;
    this._jumped = true;
    this.setState({ index: next });
    this._goTo(matches[next]);
  };

  _onClear = () => {
    if (this._searchTimeout) {
      clearTimeout(this._searchTimeout);
    }
    this.setState({ query: '' });
    this._setMatches(null);
    this._inputRef.current?.focus();
  };

  _focusSearch = () => {
    this._inputRef.current?.focus();
    this._inputRef.current?.select();
  };

  _onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      this._step(e.shiftKey ? -1 : 1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (this.state.query) {
        this._onClear();
      } else {
        e.currentTarget.blur();
      }
    }
  };

  _renderTail() {
    const { matches, index } = this.state;
    if (!matches) return null;
    const clear = (
      <button
        className="btn search-accessory-btn"
        aria-label={localized('Clear search')}
        title={localized('Clear search')}
        onClick={this._onClear}
      >
        <X size={14} strokeWidth={1.6} aria-hidden="true" />
      </button>
    );
    if (!matches.length) {
      return (
        <>
          <span className="search-count none">{localized('No results')}</span>
          {clear}
        </>
      );
    }
    return (
      <>
        <span className="search-count">{localized('%@ of %@', index + 1, matches.length)}</span>
        <button
          className="btn search-accessory-btn"
          aria-label={localized('Previous result')}
          title={localized('Previous result')}
          onClick={() => this._step(-1)}
        >
          <ChevronUp size={14} strokeWidth={1.6} aria-hidden="true" />
        </button>
        <button
          className="btn search-accessory-btn"
          aria-label={localized('Next result')}
          title={localized('Next result')}
          onClick={() => this._step(1)}
        >
          <ChevronDown size={14} strokeWidth={1.6} aria-hidden="true" />
        </button>
        {clear}
      </>
    );
  }

  render() {
    const { query, focused, loading } = this.state;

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
            value={query}
            onChange={this._onInputChange}
            onFocus={() => this.setState({ focused: true })}
            onBlur={() => this.setState({ focused: false })}
            onKeyDown={this._onKeyDown}
          />
          <span aria-live="polite" className="search-tail">
            {this._renderTail()}
          </span>
        </KeyCommandsRegion>
      </BindGlobalCommands>
    );
  }
}
