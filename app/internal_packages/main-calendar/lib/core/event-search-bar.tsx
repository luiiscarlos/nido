import React, { Component } from 'react';
import moment from 'moment-timezone';
import { Rx, Event, Calendar, DatabaseStore, localized } from 'mailspring-exports';
import { RetinaImg, KeyCommandsRegion, BindGlobalCommands } from 'mailspring-component-kit';
import { X } from 'lucide-react';
import { EventOccurrence, occurrencesForEvents, occurrenceStartUnix } from './calendar-data-source';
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

/**
 * Event search. The matches go to the event list beside the calendar (see onMatchesChange); the
 * calendar keeps them lit and dims the rest, and typing never moves it, so the focus stays here.
 */
export class EventSearchBar extends Component<EventSearchBarProps, EventSearchBarState> {
  static displayName = 'EventSearchBar';

  private _searchTimeout: ReturnType<typeof setTimeout> | null = null;
  private _inputRef = React.createRef<HTMLInputElement>();
  private _disposable?: Disposable;

  constructor(props: EventSearchBarProps) {
    super(props);
    this.state = {
      query: '',
      matches: null,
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

  _setMatches(matches: EventOccurrence[] | null) {
    this.setState({ matches, loading: false });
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
      });
      this._setMatches(orderMatches(matches));
    } catch (error) {
      console.error('Event search error:', error);
      this._setMatches([]);
    }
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

  // Escape in steps: clear, then leave the field.
  _onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    if (this.state.query) {
      this._onClear();
    } else {
      e.currentTarget.blur();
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
            aria-controls="calendar-event-list"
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
