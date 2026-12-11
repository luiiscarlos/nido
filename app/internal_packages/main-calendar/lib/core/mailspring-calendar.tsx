import moment, { Moment } from 'moment';
import React from 'react';
import { ipcRenderer } from 'electron';
import {
  Rx,
  DatabaseStore,
  AccountStore,
  Calendar,
  Account,
  Actions,
  localized,
  CalendarDateUtils,
  DestroyEventTask,
  Event,
  SyncbackEventTask,
  ICSEventHelpers,
} from 'mailspring-exports';
import {
  ScrollRegion,
  ResizableRegion,
  KeyCommandsRegion,
  MiniMonthView,
  NidoSelect,
  DatePicker,
} from 'mailspring-component-kit';
import { ChevronLeft, ChevronRight, PanelRight, Settings2 } from 'lucide-react';
import { CalendarMenuCommands } from '../calendar-menu-commands';
import { QuickEventButton } from '../quick-event-button';
import { importICSFile } from '../ics-import';
import { exportICSFile } from '../ics-export';
import { EventSearchBar } from './event-search-bar';
import { SearchMatchContext } from './search-match-context';
import { DayIndicator, dayMark } from './day-chip';
import { DayView } from './day-view';
import { WeekView } from './week-view';
import { MonthView } from './month-view';
import { YearView } from './year-view';
import { CalendarSourceList } from './calendar-source-list';
import { EventList } from './event-list';
import {
  CalendarDataSource,
  EventOccurrence,
  FocusedEventInfo,
  coveredDates,
  eventCoversDate,
  occurrenceStartUnix,
  occurrenceEndUnix,
} from './calendar-data-source';
import { CalendarView, DEFAULT_TIMED_EVENT_DURATION_SECONDS } from './calendar-constants';
import { CalendarEmptyState } from './calendar-empty-state';
import {
  setCalendarColors,
  getColorCacheVersion,
  getEditableCalendars,
  showNoEditableCalendarsError,
  showReadOnlyCalendarError,
  invalidateThemeTextColorCache,
  shiftEndWithStart,
  clampEnd,
} from './calendar-helpers';
import { Disposable } from 'rx-core';
import { CalendarEventArgs } from './calendar-event-container';
import { CalendarEventPopover } from './calendar-event-popover';
import {
  DragState,
  HitZone,
  DEFAULT_DRAG_CONFIG,
  MONTH_VIEW_DRAG_CONFIG,
} from './calendar-drag-types';
import {
  createDragState,
  updateDragState,
  parseEventIdFromOccurrence,
  snapAllDayTimes,
  canMoveEvent,
} from './calendar-drag-utils';
import { showRecurringEventDialog } from './recurring-event-dialog';
import { modifyEventWithRecurringSupport, EventTimeChangeOptions } from './recurring-event-actions';

const DISABLED_CALENDARS = 'mailspring.disabledCalendars';
const CALENDAR_VIEW = 'mailspring.calendarView';
const CALENDAR_LIST_VISIBLE = 'mailspring.calendarListVisible';
const EVENT_LIST_VISIBLE = 'mailspring.calendarEventListVisible';

const VIEWS = {
  [CalendarView.DAY]: DayView,
  [CalendarView.WEEK]: WeekView,
  [CalendarView.MONTH]: MonthView,
  [CalendarView.YEAR]: YearView,
};

export interface EventRendererProps {
  focusedEvent: FocusedEventInfo | null;
  selectedEvents: EventOccurrence[];
  onEventClick: (e: React.MouseEvent<any>, event: EventOccurrence) => void;
  onEventDoubleClick: (event: EventOccurrence) => void;
  onEventFocused: (event: EventOccurrence) => void;
}

export interface MailspringCalendarViewProps extends EventRendererProps {
  dataSource: CalendarDataSource;
  disabledCalendars: string[];
  focusedMoment: Moment;
  onChangeView: (view: CalendarView) => void;
  onChangeFocusedMoment: (moment: Moment) => void;
  /** Opens a day in the day view (a day heading was clicked). */
  onOpenDay: (day: Moment) => void;
  onCalendarMouseUp: (args: CalendarEventArgs) => void;
  onCalendarMouseDown: (args: CalendarEventArgs) => void;
  onCalendarMouseMove: (args: CalendarEventArgs) => void;
  onCalendarClick: (args: CalendarEventArgs) => void;
  onCalendarDoubleClick: (args: CalendarEventArgs) => void;

  // Drag-related props
  dragState: DragState | null;
  onEventDragStart: (
    event: EventOccurrence,
    mouseEvent: React.MouseEvent,
    hitZone: HitZone
  ) => void;

  /** Set of calendar IDs that are read-only (events in these calendars cannot be dragged) */
  readOnlyCalendarIds: Set<string>;

  /** Fail-closed read-only check; prefer this over readOnlyCalendarIds for write decisions */
  isCalendarReadOnly: (calendarId: string) => boolean;
}

/*
 * Mailspring Calendar
 */
interface MailspringCalendarProps {}

interface MailspringCalendarState {
  view: CalendarView;
  selectedEvents: EventOccurrence[];
  focusedEvent: FocusedEventInfo | null;
  accounts?: Account[];
  calendars: Calendar[];
  calendarsLoaded: boolean;
  focusedMoment: Moment;
  disabledCalendars: string[];
  dragState: DragState | null;
  calendarListVisible: boolean;
  eventListVisible: boolean;
  readOnlyCalendarIds: Set<string>;
  themeVersion: number;
  searchMatches: EventOccurrence[] | null;
  searchMatchIds: Set<string> | null;
  miniEvents: EventOccurrence[];
}

export class MailspringCalendar extends React.Component<
  MailspringCalendarProps,
  MailspringCalendarState
> {
  static displayName = 'MailspringCalendar';

  static DayView = DayView;
  static WeekView = WeekView;

  static containerStyles = {
    height: '100%',
  };

  _disposable?: Disposable;
  _themeDisposable?: { dispose(): void };
  _unlisten?: () => void;
  _dataSource = new CalendarDataSource();
  _miniDataSource = new CalendarDataSource();
  _miniSub?: Disposable;

  constructor(props: MailspringCalendarProps) {
    super(props);
    this.state = {
      calendars: [],
      calendarsLoaded: false,
      focusedEvent: null,
      selectedEvents: [],
      // A view saved before Agenda was removed falls back to the week.
      view: VIEWS[AppEnv.config.get(CALENDAR_VIEW)]
        ? AppEnv.config.get(CALENDAR_VIEW)
        : CalendarView.WEEK,
      focusedMoment: moment(),
      disabledCalendars: AppEnv.config.get(DISABLED_CALENDARS) || [],
      dragState: null,
      calendarListVisible: AppEnv.config.get(CALENDAR_LIST_VISIBLE) !== false,
      eventListVisible: AppEnv.config.get(EVENT_LIST_VISIBLE) !== false,
      readOnlyCalendarIds: new Set<string>(),
      themeVersion: 0,
      searchMatches: null,
      searchMatchIds: null,
      miniEvents: [],
    };
  }

  componentDidMount() {
    this._disposable = this._subscribeToCalendars();
    this._subscribeMiniMonth();
    this._unlisten = Actions.focusCalendarEvent.listen(this._focusEvent);
    this._themeDisposable = AppEnv.themes.onDidChangeActiveThemes(() => {
      invalidateThemeTextColorCache();
      this.setState((s) => ({ themeVersion: s.themeVersion + 1 }));
    });
    window.addEventListener('resize', this._onWindowResize);
  }

  // The calendar list keeps its share of the window (sheet.tsx does the same for columns).
  _onWindowResize = () => this.forceUpdate();

  // A fraction of the window until the user resizes it (264 px of 1416 for the calendars, 280 for
  // the event list, chosen by hand); values over 1 are pixels saved before widths were fractions.
  _columnWidth(id: string, defaultShare: number) {
    const share = AppEnv.getColumnWidth(id) ?? defaultShare;
    return share > 1 ? share : Math.round(share * window.innerWidth);
  }

  componentDidUpdate(_prevProps: MailspringCalendarProps, prevState: MailspringCalendarState) {
    if (
      !prevState.focusedMoment.isSame(this.state.focusedMoment, 'month') ||
      prevState.disabledCalendars !== this.state.disabledCalendars
    ) {
      this._subscribeMiniMonth();
    }
  }

  // The mini month's six weeks, for its per-day event indicator.
  _subscribeMiniMonth() {
    const start = moment(this.state.focusedMoment).startOf('month').startOf('week');
    this._miniSub?.dispose();
    this._miniSub = this._miniDataSource
      .buildObservable({
        disabledCalendars: this.state.disabledCalendars,
        startUnix: start.unix(),
        endUnix: moment(start).add(6, 'weeks').unix(),
      })
      .subscribe(({ events }) => this.setState({ miniEvents: events }));
  }

  componentWillUnmount() {
    // The component is unmounting, dispose subscriptions
    this._miniSub?.dispose();
    this._disposable?.dispose();
    this._themeDisposable?.dispose();
    window.removeEventListener('resize', this._onWindowResize);
    if (this._unlisten) {
      this._unlisten();
    }
  }

  _subscribeToCalendars() {
    const calQuery = DatabaseStore.findAll<Calendar>(Calendar);
    const calQueryObs = Rx.Observable.fromQuery(calQuery);
    const accQueryObs = Rx.Observable.fromStore(AccountStore);
    const configObs = Rx.Observable.fromConfig<string[] | undefined>(DISABLED_CALENDARS);

    return Rx.Observable.combineLatest(calQueryObs, accQueryObs, configObs).subscribe(
      ([calendars, accountStore, disabledCalendars]) => {
        // Update the color cache with synced calendar colors from CalDAV
        setCalendarColors(calendars);

        const readOnlyCalendarIds = new Set<string>();
        for (const calendar of calendars) {
          if (calendar.readOnly) {
            readOnlyCalendarIds.add(calendar.id);
          }
        }

        this.setState({
          calendars: calendars,
          calendarsLoaded: true,
          accounts: accountStore.accounts(),
          disabledCalendars: disabledCalendars || [],
          readOnlyCalendarIds,
        });
      }
    );
  }

  /**
   * Single source of truth for whether an event's calendar may be written to.
   * Fails closed until the calendar subscription first emits, since events render
   * from an independent subscription and can paint before calendars resolve.
   */
  _isCalendarReadOnly = (calendarId: string): boolean => {
    return !this.state.calendarsLoaded || this.state.readOnlyCalendarIds.has(calendarId);
  };

  onChangeView = (view: CalendarView) => {
    // If an event is selected, jump the new view to where it lives so it stays visible and
    // selected (matching Apple Calendar) — switching to a narrow view could otherwise leave the
    // selected event off-screen.
    const selected = this.state.selectedEvents[0];
    const focusedMoment = selected
      ? moment.unix(occurrenceStartUnix(selected))
      : this.state.focusedMoment;
    // Clear any active drag state when changing views
    this.setState({ view, dragState: null, focusedMoment });
    AppEnv.config.set(CALENDAR_VIEW, view);
  };

  // A day picked in the mini month or in a day heading opens in the day view.
  _openDay = (day: Moment) => {
    this.setState({
      view: CalendarView.DAY,
      focusedMoment: day,
      focusedEvent: null,
      dragState: null,
    });
    AppEnv.config.set(CALENDAR_VIEW, CalendarView.DAY);
  };

  onChangeFocusedMoment = (focusedMoment: Moment) => {
    this.setState({ focusedMoment, focusedEvent: null });
  };

  _focusEvent = (event: FocusedEventInfo) => {
    this.setState({
      focusedMoment: moment(event.start * 1000),
      focusedEvent: event,
    });
  };

  // Anchored to the event in the grid, or to `anchor` (a row of the event list).
  _openEventPopover(eventModel: EventOccurrence, anchor?: HTMLElement) {
    const eventEl = anchor || document.getElementById(eventModel.id);
    if (!eventEl) {
      return;
    }

    // In day view, events span most of the horizontal width, so opening
    // the popover to the right/left causes horizontal scrolling. Use
    // down/up positioning instead for day view.
    const isDayView = !anchor && this.state.view === CalendarView.DAY;
    const direction = isDayView ? 'down' : 'right';
    const fallbackDirection = isDayView ? 'up' : 'left';

    Actions.openPopover(
      <CalendarEventPopover
        event={eventModel}
        isCalendarReadOnly={this._isCalendarReadOnly(eventModel.calendarId)}
        calendarName={this.state.calendars.find((c) => c.id === eventModel.calendarId)?.name}
      />,
      {
        originRect: eventEl.getBoundingClientRect(),
        direction,
        fallbackDirection,
        closeOnAppBlur: false,
      }
    );
  }

  _onEventClick = (e: React.MouseEvent, event: EventOccurrence) => {
    let next = [...this.state.selectedEvents];

    if (e.shiftKey || e.metaKey) {
      const idx = next.findIndex(({ id }) => event.id === id);
      if (idx === -1) {
        next.push(event);
      } else {
        next.splice(idx, 1);
      }
    } else {
      next = [event];
    }

    // Close any open popover when clicking an event (e.g., if another event's
    // popover was open, it should close when selecting a different event)
    Actions.closePopover();

    this.setState({
      selectedEvents: next,
      focusedEvent: null,
    });
  };

  /**
   * Handle single click on the calendar background (not on an event).
   * Deselects all events and closes any open popover.
   */
  _onCalendarClick = (_args: CalendarEventArgs) => {
    if (this.state.selectedEvents.length > 0) {
      this.setState({ selectedEvents: [], focusedEvent: null });
    }
    Actions.closePopover();
  };

  _onEventDoubleClick = (occurrence: EventOccurrence) => {
    this._openEventPopover(occurrence);
  };

  /**
   * Handle double-click on the calendar background to create a new event.
   * The CalendarEventArgs contains the time at the click position.
   */
  _onCalendarDoubleClick = (args: CalendarEventArgs) => {
    if (args.time === null) {
      return;
    }

    // Find writable calendars
    const editableCalendars = getEditableCalendars(
      this.state.calendars,
      this.state.disabledCalendars || []
    );
    if (editableCalendars.length === 0) {
      showNoEditableCalendarsError();
      return;
    }

    // Snap start time to 30-minute intervals for day/week view,
    // or use 9 AM for month view / all-day area
    let startUnix: number;
    const isAllDay = args.containerType === 'all-day-area' || args.containerType === 'month-cell';

    if (isAllDay) {
      // For month/all-day, start at beginning of the day
      const dayStart = moment(args.time * 1000)
        .startOf('day')
        .unix();
      startUnix = dayStart;
    } else {
      // Snap to nearest 30-minute interval
      const thirtyMinutes = 30 * 60;
      startUnix = Math.round(args.time / thirtyMinutes) * thirtyMinutes;
    }

    const endUnix = isAllDay
      ? CalendarDateUtils.nextDayStartUnix(CalendarDateUtils.calendarDateFromUnix(startUnix))
      : startUnix + DEFAULT_TIMED_EVENT_DURATION_SECONDS;

    // Build a temporary EventOccurrence to open the popover in "new event" mode. Build the
    // right variant — an all-day new event carries dates only, like every other occurrence.
    const base = {
      id: `__new_event_${Date.now()}`,
      ...coveredDates(startUnix, endUnix, isAllDay),
      title: '',
      description: '',
      location: '',
      isRecurring: false,
      isCancelled: false,
      isPending: false,
      isException: false,
      organizer: null,
      attendees: [],
      accountId: editableCalendars[0].accountId,
      calendarId: editableCalendars[0].id,
    };
    const newEventOccurrence: EventOccurrence = isAllDay
      ? { ...base, isAllDay: true }
      : { ...base, isAllDay: false, start: startUnix, end: endUnix };

    // Open the popover anchored near the mouse position
    const originRect = new DOMRect(args.mouseEvent.clientX - 1, args.mouseEvent.clientY - 1, 2, 2);

    Actions.openPopover(
      <CalendarEventPopover
        event={newEventOccurrence}
        isNewEvent
        calendars={this.state.calendars}
        accounts={this.state.accounts}
        disabledCalendars={this.state.disabledCalendars}
      />,
      {
        originRect,
        direction: 'right',
        fallbackDirection: 'left',
        closeOnAppBlur: false,
      }
    );
  };

  // Fires once the focused event has scrolled itself into view. Clearing the flag here keeps
  // a later unrelated re-render from re-running that scroll (and reopening the popover).
  _onEventFocused = (occurrence: EventOccurrence) => {
    this._openEventPopover(occurrence);
    this.setState({ focusedEvent: null });
  };

  _onDeleteSelectedEvents = async () => {
    if (this.state.selectedEvents.length === 0) {
      return;
    }

    // Partition before prompting so the dialog can disclose a partial delete
    const selected = this.state.selectedEvents;
    const deletable = selected.filter((o) => !this._isCalendarReadOnly(o.calendarId));
    if (deletable.length === 0) {
      showReadOnlyCalendarError();
      return;
    }
    const skipped = selected.length - deletable.length;

    // Show initial confirmation dialog
    const response = await require('mailspring-component-kit').showNidoDialog({
      kind: 'danger',
      buttons: [localized('Delete'), localized('Cancel')],
      message: localized('Delete or decline these events?'),
      detail: skipped
        ? localized(
            "%1$@ of the %2$@ selected events will be deleted. The rest are on read-only calendars and can't be changed.",
            deletable.length,
            selected.length
          )
        : localized(
            `Are you sure you want to delete or decline invitations for the selected event(s)?`
          ),
    });

    if (response !== 0) {
      return; // User cancelled
    }

    for (const occurrence of deletable) {
      await this._deleteEvent(occurrence);
    }
  };

  /**
   * Delete a single event occurrence, handling recurring events appropriately
   */
  async _deleteEvent(occurrence: EventOccurrence) {
    try {
      // Parse the event ID from the occurrence ID (handles recurring instance IDs)
      const eventId = parseEventIdFromOccurrence(occurrence.id);

      // Fetch the full event from database to get ICS data
      const event = await DatabaseStore.find<Event>(Event, eventId);
      if (!event) {
        console.error('Could not find event to delete:', eventId);
        return;
      }

      // Check if this is a recurring event (and not already an exception)
      const isRecurring = ICSEventHelpers.isRecurringEvent(event.ics);

      if (event.isRecurrenceException()) {
        // Deleting a moved occurrence means cancelling it on the master; see
        // removeInlineException for why the row must never be destroyed on its own.
        const master = await DatabaseStore.findBy<Event>(Event, {
          accountId: event.accountId,
          calendarId: event.calendarId,
          icsuid: event.icsuid,
          recurrenceId: '',
        });
        if (master) {
          await this._cancelExceptionOccurrence(master, event);
          return;
        }
      }

      if (isRecurring && !event.isRecurrenceException()) {
        // Show recurring event dialog
        const choice = await showRecurringEventDialog('delete', occurrence.title);

        if (choice === 'cancel') {
          return; // User cancelled this deletion
        }

        if (choice === 'this-occurrence') {
          // Delete only this occurrence by adding EXDATE to master
          await this._deleteOccurrence(event, occurrence);
        } else {
          // Delete entire series
          await this._deleteEntireEvent(event);
        }
      } else {
        // Non-recurring event or already an exception - delete normally
        await this._deleteEntireEvent(event);
      }
    } catch (error) {
      console.error('Failed to delete event:', error);
      AppEnv.showErrorDialog({
        title: localized('Delete Failed'),
        message: localized('Failed to delete the event. Please try again.'),
      });
    }
  }

  /**
   * Delete a single occurrence of a recurring event by adding EXDATE to master.
   * Supports undo - restores the original ICS without the EXDATE.
   */
  async _deleteOccurrence(masterEvent: Event, occurrence: EventOccurrence) {
    // Capture original state for undo BEFORE modifying
    const undoData = {
      ics: masterEvent.ics,
      recurrenceStart: masterEvent.recurrenceStart,
      recurrenceEnd: masterEvent.recurrenceEnd,
    };

    // Add EXDATE to exclude this occurrence
    masterEvent.ics = ICSEventHelpers.addExclusionDate(
      masterEvent.ics,
      occurrenceStartUnix(occurrence),
      occurrence.isAllDay
    );

    // Queue syncback with undo support
    const task = SyncbackEventTask.forUpdating({
      event: masterEvent,
      undoData,
      description: localized('Delete occurrence'),
    });
    Actions.queueTask(task);
  }

  /** Cancels the occurrence an inline exception overrides, by editing the master. */
  async _cancelExceptionOccurrence(masterEvent: Event, exceptionEvent: Event) {
    const undoData = {
      ics: masterEvent.ics,
      recurrenceStart: masterEvent.recurrenceStart,
      recurrenceEnd: masterEvent.recurrenceEnd,
    };

    const updated = ICSEventHelpers.removeInlineException(
      masterEvent.ics,
      exceptionEvent.recurrenceId
    );
    if (updated === masterEvent.ics) {
      // The row and its master disagree about which occurrence this is. Both live in one
      // resource, so a DELETE would take the series; refuse rather than guess.
      AppEnv.showErrorDialog({
        title: localized('Delete Failed'),
        message: localized(
          'This occurrence could not be found in its series. Refresh the calendar and try again.'
        ),
      });
      return;
    }

    masterEvent.ics = updated;
    Actions.queueTask(
      SyncbackEventTask.forUpdating({
        event: masterEvent,
        undoData,
        description: localized('Delete occurrence'),
      })
    );
  }

  /**
   * Delete an entire event (or series)
   */
  async _deleteEntireEvent(event: Event) {
    Actions.queueTask(DestroyEventTask.forRemoving({ events: [event] }));
  }

  /**
   * Get the drag configuration based on the current view
   */
  _getDragConfig() {
    return this.state.view === CalendarView.MONTH ? MONTH_VIEW_DRAG_CONFIG : DEFAULT_DRAG_CONFIG;
  }

  /**
   * A grab waiting for its position: the event's mousedown lands here first, then bubbles to
   * the CalendarEventContainer, whose hit-test hands _onCalendarMouseDown the grid time and
   * container coordinates under the cursor — the same frame every later drag target uses.
   */
  _pendingDrag: { event: EventOccurrence; hitZone: HitZone } | null = null;

  _onEventDragStart = (event: EventOccurrence, _mouseEvent: React.MouseEvent, hitZone: HitZone) => {
    this._pendingDrag = { event, hitZone };
  };

  /**
   * Handle mouse move during drag
   */
  _onCalendarMouseMove = (args: CalendarEventArgs) => {
    if (!this.state.dragState) {
      return;
    }

    // args.time can be null if mouse is not over a valid calendar area
    if (args.time === null || args.x === null || args.y === null) {
      return;
    }

    const config = this._getDragConfig();

    const newDragState = updateDragState(
      this.state.dragState,
      args.time,
      args.x,
      args.y,
      args.containerType,
      config
    );

    // Only update state if something changed
    if (newDragState !== this.state.dragState) {
      this.setState({ dragState: newDragState });
    }
  };

  /**
   * Handle mouse up to complete drag
   */
  _onCalendarMouseUp = (args: CalendarEventArgs) => {
    if (!this.state.dragState) {
      return;
    }

    const { dragState } = this.state;

    // Check if we actually dragged (threshold exceeded)
    if (!dragState.isDragging) {
      // Didn't drag far enough, treat as a click
      this.setState({ dragState: null });
      return;
    }

    // Check if the times OR the kind actually changed. A timed event dropped on the all-day
    // row can convert with identical instants (e.g. a midnight-to-midnight event), so a
    // times-only check would silently drop the conversion.
    if (
      dragState.previewStart === dragState.originalStart &&
      dragState.previewEnd === dragState.originalEnd &&
      dragState.previewIsAllDay === dragState.event.isAllDay
    ) {
      // No change, just clear state
      this.setState({ dragState: null });
      return;
    }

    // Persist the change
    this._persistDragChange(dragState);
  };

  _onCalendarMouseDown = (args: CalendarEventArgs) => {
    const pending = this._pendingDrag;
    this._pendingDrag = null;
    if (!pending || args.time === null) {
      return;
    }
    const dragState = createDragState(
      pending.event,
      pending.hitZone,
      args.time,
      args.x,
      args.y,
      this._getDragConfig()
    );
    this.setState({ dragState });
  };

  /**
   * Handle keyboard shortcuts for moving/resizing events
   */
  _onMoveSelectedEvent = (direction: 'up' | 'down' | 'left' | 'right', isResize: boolean) => {
    if (this.state.selectedEvents.length === 0) {
      return;
    }

    const occurrence = this.state.selectedEvents[0];

    if (!canMoveEvent(occurrence, this._isCalendarReadOnly(occurrence.calendarId))) {
      return;
    }

    // All-day events have no time of day, so up/down has nothing to move
    if (occurrence.isAllDay && (direction === 'up' || direction === 'down')) {
      return;
    }

    // Calculate time delta based on view and direction
    // Day/Week view: up/down changes time, left/right changes day
    // Month view: left/right changes day
    const isDayOrWeekView =
      this.state.view === CalendarView.DAY || this.state.view === CalendarView.WEEK;
    let timeDelta = 0;

    if (isDayOrWeekView) {
      if (direction === 'up') {
        timeDelta = -900; // 15 minutes earlier
      } else if (direction === 'down') {
        timeDelta = 900; // 15 minutes later
      } else if (direction === 'left') {
        timeDelta = -86400; // 1 day earlier
      } else if (direction === 'right') {
        timeDelta = 86400; // 1 day later
      }
    } else {
      // Month view: left/right changes day
      if (direction === 'left') {
        timeDelta = -86400; // 1 day earlier
      } else if (direction === 'right') {
        timeDelta = 86400; // 1 day later
      }
    }

    if (timeDelta === 0) {
      return;
    }

    // Apply the change
    this._applyKeyboardEventChange(occurrence, timeDelta, isResize);
  };

  /**
   * Apply a keyboard-initiated event change.
   * Handles recurring events by showing the dialog to choose between
   * modifying this occurrence or all occurrences.
   */
  async _applyKeyboardEventChange(
    occurrence: EventOccurrence,
    timeDelta: number,
    isResize: boolean
  ) {
    try {
      const eventId = parseEventIdFromOccurrence(occurrence.id);
      const event = await DatabaseStore.find<Event>(Event, eventId);

      if (!event) {
        console.error('Could not find event to update:', eventId);
        return;
      }

      // The keyboard pipeline is unix, so derive instants for all-day occurrences (dates only).
      const occStart = occurrenceStartUnix(occurrence);
      const occEnd = occurrenceEndUnix(occurrence);
      let newStart: number;
      let newEnd: number;

      if (occurrence.isAllDay) {
        // Only left/right reaches here, so the delta is a day in either direction. Shifting
        // by calendar days rather than 86400 seconds keeps the times on midnight across a
        // DST transition, where a seconds shift overshoots and snaps up an extra day.
        const days = Math.sign(timeDelta);
        newStart = isResize ? occStart : CalendarDateUtils.shiftedDayStartUnix(occStart, days);
        newEnd = isResize
          ? clampEnd(newStart, CalendarDateUtils.shiftedDayStartUnix(occEnd, days), true)
          : shiftEndWithStart(occStart, occEnd, newStart, true);
        const snapped = snapAllDayTimes(newStart, newEnd);
        newStart = snapped.start;
        newEnd = snapped.end;
      } else if (isResize) {
        // Shift+Arrow: resize the event (change end time only)
        newStart = occStart;
        newEnd = clampEnd(newStart, occEnd + timeDelta, false);
      } else {
        // Arrow: move the event (change both start and end)
        newStart = occStart + timeDelta;
        newEnd = occEnd + timeDelta;
      }

      // Resizing at the minimum duration clamps back to the current end, so the change can
      // be a no-op. Bail like the mouse-up path does, rather than queueing a syncback and an
      // undo toast for an identical event — or prompting for a recurring series that won't move.
      if (newStart === occStart && newEnd === occEnd) {
        return;
      }

      // Use shared utility for recurring event support (shows dialog if needed)
      const options: EventTimeChangeOptions = {
        event,
        // For inline exceptions, use the RECURRENCE-ID value (recurrenceIdStart), NOT the
        // exception's moved DTSTART (start). Using start would produce the wrong RECURRENCE-ID
        // in the new exception, causing the upsert to miss the existing one and leave a duplicate.
        originalOccurrenceStart: occurrence.recurrenceIdStart ?? occStart,
        newStart,
        newEnd,
        isAllDay: occurrence.isAllDay,
        isException: occurrence.isException,
        description: isResize ? localized('Resize event') : localized('Move event'),
      };

      await modifyEventWithRecurringSupport(
        options,
        isResize ? 'resize' : 'move',
        occurrence.title
      );
    } catch (error) {
      console.error('Failed to apply keyboard event change:', error);
      AppEnv.showErrorDialog({
        title: localized('Update Failed'),
        message: localized('Failed to update the event. Please try again.'),
      });
    }
  }

  /**
   * Persist the drag change to the database.
   * Undo support is automatically provided by SyncbackEventTask.
   */
  async _persistDragChange(dragState: DragState): Promise<void> {
    // Clear the drag state immediately for responsive UI
    this.setState({ dragState: null });

    try {
      // Parse the event ID from the occurrence ID
      const eventId = parseEventIdFromOccurrence(dragState.event.id);

      const event = await DatabaseStore.find<Event>(Event, eventId);
      if (!event) {
        console.error('Could not find event to update:', eventId);
        return;
      }

      if (this._isCalendarReadOnly(event.calendarId)) {
        console.warn('Cannot modify event in read-only calendar');
        return;
      }

      // Handle all-day events - snap times to day boundaries
      let newStart = dragState.previewStart;
      let newEnd = dragState.previewEnd;

      if (dragState.previewIsAllDay) {
        const snapped = snapAllDayTimes(newStart, newEnd);
        newStart = snapped.start;
        newEnd = snapped.end;
      }

      // Use shared utility for the modification logic (includes undo support)
      const options: EventTimeChangeOptions = {
        event,
        // For inline exceptions, use the RECURRENCE-ID value (recurrenceIdStart), NOT the
        // exception's moved DTSTART (start). Using start would produce the wrong RECURRENCE-ID
        // in the new exception, causing the upsert to miss the existing one and leave a duplicate.
        originalOccurrenceStart:
          dragState.event.recurrenceIdStart ?? occurrenceStartUnix(dragState.event),
        newStart,
        newEnd,
        isAllDay: dragState.previewIsAllDay,
        isException: dragState.event.isException,
        description:
          dragState.mode === 'move' ? localized('Move event') : localized('Resize event'),
      };

      await modifyEventWithRecurringSupport(
        options,
        dragState.mode === 'move' ? 'move' : 'resize',
        dragState.event.title
      );
    } catch (error) {
      console.error('Failed to persist drag change:', error);
      AppEnv.showErrorDialog({
        title: localized('Update Failed'),
        message: localized('Failed to update the event. Please try again.'),
      });
    }
  }

  /**
   * Navigate to the next period based on the current view.
   */
  _onNavigateNext = () => {
    const { view, focusedMoment } = this.state;
    let newMoment: Moment;
    switch (view) {
      case CalendarView.DAY:
        newMoment = moment(focusedMoment).add(1, 'day');
        break;
      case CalendarView.WEEK:
        newMoment = moment(focusedMoment).add(1, 'week');
        break;
      case CalendarView.MONTH:
        newMoment = moment(focusedMoment).add(1, 'month');
        break;
      case CalendarView.YEAR:
        newMoment = moment(focusedMoment).add(1, 'year');
        break;
      default:
        return;
    }
    this.onChangeFocusedMoment(newMoment);
  };

  /**
   * Navigate to the previous period based on the current view.
   */
  _onNavigatePrevious = () => {
    const { view, focusedMoment } = this.state;
    let newMoment: Moment;
    switch (view) {
      case CalendarView.DAY:
        newMoment = moment(focusedMoment).subtract(1, 'day');
        break;
      case CalendarView.WEEK:
        newMoment = moment(focusedMoment).subtract(1, 'week');
        break;
      case CalendarView.MONTH:
        newMoment = moment(focusedMoment).subtract(1, 'month');
        break;
      case CalendarView.YEAR:
        newMoment = moment(focusedMoment).subtract(1, 'year');
        break;
      default:
        return;
    }
    this.onChangeFocusedMoment(newMoment);
  };

  /**
   * Toggle calendar list sidebar visibility.
   */
  _onToggleCalendarList = () => {
    const visible = !this.state.calendarListVisible;
    this.setState({ calendarListVisible: visible });
    AppEnv.config.set(CALENDAR_LIST_VISIBLE, visible);
  };

  _onToggleEventList = () => {
    const visible = !this.state.eventListVisible;
    this._listOpenedBySearch = false;
    this.setState({ eventListVisible: visible });
    AppEnv.config.set(EVENT_LIST_VISIBLE, visible);
  };

  _renderEventListToggle() {
    const shown = this.state.eventListVisible;
    const label = localized(shown ? 'Hide event list' : 'Show event list');
    return (
      <button
        className="btn btn-toolbar calendar-event-list-toggle"
        title={label}
        aria-label={label}
        aria-expanded={shown}
        onClick={this._onToggleEventList}
      >
        <PanelRight size={16} strokeWidth={1.6} aria-hidden="true" />
      </button>
    );
  }

  _renderSearch() {
    return (
      <EventSearchBar
        calendars={this.state.calendars}
        onMatchesChange={this._onSearchMatchesChange}
      />
    );
  }

  // From today in the month and year views (or the month's first day if today is elsewhere), from
  // the focused day in the others, to the month's end; while searching, every match.
  _renderEventList() {
    const { view, focusedMoment, miniEvents, searchMatches } = this.state;
    const today = moment().startOf('day');
    const from =
      view === CalendarView.MONTH || view === CalendarView.YEAR
        ? today.isSame(focusedMoment, 'month')
          ? today
          : moment(focusedMoment).startOf('month')
        : moment(focusedMoment).startOf('day');
    const until = moment(focusedMoment).endOf('month').unix();
    const events =
      searchMatches ||
      miniEvents.filter(
        (e) => occurrenceEndUnix(e) > from.unix() && occurrenceStartUnix(e) < until
      );
    return (
      <EventList
        events={events}
        from={searchMatches ? moment(0) : from}
        searching={!!searchMatches}
        calendars={this.state.calendars}
        onOpen={(event, anchor) => this._openEventPopover(event, anchor)}
      />
    );
  }

  _onRefreshCalendars = () => {
    ipcRenderer.send('command', 'application:sync-calendar');
  };

  _shouldShowEmptyState() {
    return this.state.calendarsLoaded && this.state.calendars.length === 0;
  }

  // Set while the event list is open only because a search opened it.
  _listOpenedBySearch = false;

  // The matches show in the event list, so a search opens it and clearing the search closes it
  // again if the search was what opened it. The saved setting is left alone.
  _onSearchMatchesChange = (matches: EventOccurrence[] | null) => {
    let { eventListVisible } = this.state;
    if (matches && !eventListVisible) {
      eventListVisible = this._listOpenedBySearch = true;
    } else if (!matches && this._listOpenedBySearch) {
      eventListVisible = this._listOpenedBySearch = false;
    }
    this.setState({
      searchMatches: matches,
      searchMatchIds: matches ? new Set(matches.map((m) => m.id)) : null,
      eventListVisible,
    });
  };

  // The week view's week shows as a band in the mini month; while searching, days without a
  // match dim.
  _miniDayClassName = (day: Moment) => {
    const { searchMatches, view, focusedMoment } = this.state;
    const classes: string[] = [];
    if (view === CalendarView.WEEK && day.isSame(focusedMoment, 'week')) {
      classes.push('in-week');
      if (day.weekday() === 0) classes.push('week-start');
      if (day.weekday() === 6) classes.push('week-end');
    }
    if (searchMatches) {
      const date = CalendarDateUtils.calendarDateFromParts(day.year(), day.month() + 1, day.date());
      if (!searchMatches.some((m) => eventCoversDate(m, date))) classes.push('search-miss');
    }
    return classes.join(' ') || undefined;
  };

  _onGoToToday = () => {
    this.onChangeFocusedMoment(moment());
  };

  // Second bar, under the toolbar: the visible month, with ‹ Today › beside it when the calendar
  // list is hidden (otherwise it heads the mini month).
  _renderSubbar() {
    const { focusedMoment, view, calendarListVisible } = this.state;
    return (
      <div className="calendar-subbar">
        <div className="calendar-date-header">
          <h2 className="calendar-date-title">
            {view === CalendarView.YEAR ? (
              focusedMoment.format('YYYY')
            ) : (
              <>
                {focusedMoment.format('MMMM')} <span>{focusedMoment.format('YYYY')}</span>
              </>
            )}
          </h2>
          {!calendarListVisible && this._renderDateNav()}
        </div>
      </div>
    );
  }

  _renderDateNav() {
    return (
      <div className="calendar-date-nav">
        <button
          className="btn btn-icon"
          aria-label={localized('Previous')}
          title={localized('Previous')}
          onClick={this._onNavigatePrevious}
        >
          <ChevronLeft size={14} strokeWidth={1.6} aria-hidden="true" />
        </button>
        <button className="btn calendar-today" onClick={this._onGoToToday}>
          {localized('Today')}
        </button>
        <button
          className="btn btn-icon"
          aria-label={localized('Next')}
          title={localized('Next')}
          onClick={this._onNavigateNext}
        >
          <ChevronRight size={14} strokeWidth={1.6} aria-hidden="true" />
        </button>
      </div>
    );
  }

  // Same icon and place as the mailbox options in Mail's sidebar.
  _renderOptionsButton() {
    return (
      <button
        type="button"
        className="btn btn-icon calendar-options"
        aria-haspopup="menu"
        aria-label={localized('Calendar Options')}
        title={localized('Calendar Options')}
        onClick={this._onShowOptions}
      >
        <Settings2 size={14} strokeWidth={1.6} aria-hidden="true" />
      </button>
    );
  }

  // New event | view, in the bar's exact centre. The gaps are where the window is dragged
  // from (no title bar).
  _renderToolbar() {
    return (
      <div className="calendar-toolbar">
        <div className="calendar-toolbar-start">
          <QuickEventButton />
        </div>
        {this._renderViewTabs()}
        <div className="calendar-toolbar-end" />
      </div>
    );
  }

  _onShowOptions = () => {
    const writable = this.state.calendars.filter((c) => !this._isCalendarReadOnly(c.id));
    require('mailspring-component-kit')
      .NidoMenu.buildFromTemplate([
        {
          label: `${localized('Import Events')}...`,
          enabled: writable.length > 0,
          click: () => this._onImportEvents(writable),
        },
        {
          label: `${localized('Export Events')}...`,
          enabled: this.state.calendars.length > 0,
          click: this._onExportEvents,
        },
      ])
      .popup();
  };

  // NidoSelect options: the calendars under their account's name.
  _calendarOptions(calendars: Calendar[]) {
    return this.state.accounts.flatMap((account) => {
      const cals = calendars.filter((c) => c.accountId === account.id);
      if (!cals.length) return [];
      return [
        { label: account.label, heading: true },
        ...cals.map((c) => ({ label: c.name, value: c.id })),
      ];
    });
  }

  // One modal for the destination calendar and the file, dropped or picked.
  _onImportEvents = async (writable: Calendar[]) => {
    const choice = { calendarId: writable[0].id, path: '' };
    const options = this._calendarOptions(writable);
    const pickFile = (onPicked: (path: string) => void) =>
      AppEnv.showOpenDialog(
        {
          properties: ['openFile'],
          filters: [
            { name: localized('Calendar'), extensions: ['ics', 'ical', 'ifb', 'icalendar'] },
          ],
        },
        (paths) => paths?.[0] && onPicked(paths[0])
      );
    // The dialog renders once; the fields keep their own state and report into `choice`.
    const Fields = () => {
      const [value, setValue] = React.useState(choice);
      const [over, setOver] = React.useState(false);
      const set = (change: Partial<typeof choice>) => {
        Object.assign(choice, change);
        setValue({ ...choice });
      };
      return (
        <>
          <label htmlFor="import-calendar">{localized('Calendar')}</label>
          <NidoSelect
            id="import-calendar"
            value={value.calendarId}
            options={options}
            onChange={(calendarId) => set({ calendarId })}
          />
          <button
            type="button"
            className={`calendar-import-drop${over ? ' over' : ''}`}
            onClick={() => pickFile((path) => set({ path }))}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              const file = e.dataTransfer.files[0] as File & { path: string };
              if (file) set({ path: file.path });
            }}
          >
            {value.path
              ? require('path').basename(value.path)
              : localized('Drop an .ics file here or click to choose one')}
          </button>
        </>
      );
    };
    const pressed = await require('mailspring-component-kit').showNidoDialog({
      title: localized('Import Events'),
      message: localized('Events already in the calendar are skipped.'),
      fields: <Fields />,
      buttons: [localized('Import'), localized('Cancel')],
    });
    if (pressed !== 0) return;

    const calendar = writable.find((c) => c.id === choice.calendarId);
    if (choice.path) importICSFile(choice.path, calendar);
    else pickFile((path) => importICSFile(path, calendar));
  };

  // One modal for the calendar and the first and last day; then where to save.
  _onExportEvents = async () => {
    const { calendars } = this.state;
    const choice = {
      calendarId: calendars[0].id,
      from: moment().startOf('month').valueOf(),
      to: moment().endOf('month').valueOf(),
    };
    const options = this._calendarOptions(calendars);
    // The dialog renders once; the fields keep their own state and report into `choice`.
    const Fields = () => {
      const [value, setValue] = React.useState(choice);
      const set = (change: Partial<typeof choice>) => {
        Object.assign(choice, change);
        setValue({ ...choice });
      };
      return (
        <>
          <label htmlFor="export-calendar">{localized('Calendar')}</label>
          <NidoSelect
            id="export-calendar"
            value={value.calendarId}
            options={options}
            onChange={(calendarId) => set({ calendarId })}
          />
          <label>{localized('From')}</label>
          <DatePicker value={value.from} onChange={(from) => set({ from })} />
          <label>{localized('To')}</label>
          <DatePicker value={value.to} onChange={(to) => set({ to })} />
        </>
      );
    };
    const pressed = await require('mailspring-component-kit').showNidoDialog({
      title: localized('Export Events'),
      message: localized('Events that fall between both days go into one .ics file.'),
      fields: <Fields />,
      buttons: [localized('Export'), localized('Cancel')],
    });
    if (pressed !== 0) return;

    const calendar = calendars.find((c) => c.id === choice.calendarId);
    const [first, last] = [choice.from, choice.to].sort((x, y) => x - y).map((ms) => moment(ms));
    AppEnv.showSaveDialog(
      {
        defaultPath: `${calendar.name}.ics`,
        filters: [{ name: localized('Calendar'), extensions: ['ics'] }],
      },
      (path) => {
        if (!path) return;
        const start = first.startOf('day').toDate();
        exportICSFile(calendar, start, last.endOf('day').toDate(), path);
      }
    );
  };

  _renderViewTabs() {
    const { view } = this.state;
    return (
      <div className="calendar-view-tabs" role="tablist" aria-label={localized('View')}>
        {[CalendarView.DAY, CalendarView.WEEK, CalendarView.MONTH, CalendarView.YEAR].map((v) => (
          <button
            key={v}
            role="tab"
            aria-selected={v === view}
            onClick={() => this.onChangeView(v)}
          >
            {localized(v)}
          </button>
        ))}
      </div>
    );
  }

  // Under the toolbar, beside the view, at a fixed width so nothing moves as it opens or closes;
  // the search sits on its first row (see .calendar-body).
  _renderEventListRegion() {
    if (!this.state.eventListVisible) return null;
    return (
      <div id="calendar-event-list" className="calendar-event-list">
        {this._renderEventList()}
      </div>
    );
  }

  _renderMainContent() {
    if (this._shouldShowEmptyState()) {
      return <CalendarEmptyState />;
    }

    const CurrentView = VIEWS[this.state.view];
    return (
      <div className="calendar-main">
        <div className="calendar-body">
          {this._renderToolbar()}
          {this._renderSubbar()}
          {/* One element in both places, so the search keeps its text when the list opens. */}
          <div className="calendar-search-slot">
            {this._renderSearch()}
            {this._renderEventListToggle()}
          </div>
          <CurrentView
            key={`view-colors-${getColorCacheVersion()}-theme-${this.state.themeVersion}`}
            dataSource={this._dataSource}
            focusedMoment={this.state.focusedMoment}
            focusedEvent={this.state.focusedEvent}
            selectedEvents={this.state.selectedEvents}
            disabledCalendars={this.state.disabledCalendars}
            onChangeView={this.onChangeView}
            onChangeFocusedMoment={this.onChangeFocusedMoment}
            onOpenDay={this._openDay}
            onCalendarMouseUp={this._onCalendarMouseUp}
            onCalendarMouseDown={this._onCalendarMouseDown}
            onCalendarMouseMove={this._onCalendarMouseMove}
            onCalendarClick={this._onCalendarClick}
            onCalendarDoubleClick={this._onCalendarDoubleClick}
            onEventClick={this._onEventClick}
            onEventDoubleClick={this._onEventDoubleClick}
            onEventFocused={this._onEventFocused}
            dragState={this.state.dragState}
            onEventDragStart={this._onEventDragStart}
            readOnlyCalendarIds={this.state.readOnlyCalendarIds}
            isCalendarReadOnly={this._isCalendarReadOnly}
          />
          {this._renderEventListRegion()}
        </div>
      </div>
    );
  }

  render() {
    return (
      <CalendarMenuCommands
        onChangeView={this.onChangeView}
        onChangeFocusedMoment={this.onChangeFocusedMoment}
        onNavigateNext={this._onNavigateNext}
        onNavigatePrevious={this._onNavigatePrevious}
        onDeleteEvent={this._onDeleteSelectedEvents}
        onRefreshCalendars={this._onRefreshCalendars}
        hasSelectedEvents={this.state.selectedEvents.length > 0}
      >
        <KeyCommandsRegion
          className={`mailspring-calendar${this.state.searchMatches ? ' is-searching' : ''}${
            this.state.eventListVisible ? ' has-event-list' : ''
          }`}
          localHandlers={{
            'core:remove-from-view': this._onDeleteSelectedEvents,
            'calendar:move-event-up': () => this._onMoveSelectedEvent('up', false),
            'calendar:move-event-down': () => this._onMoveSelectedEvent('down', false),
            'calendar:move-event-left': () => this._onMoveSelectedEvent('left', false),
            'calendar:move-event-right': () => this._onMoveSelectedEvent('right', false),
            'calendar:resize-event-up': () => this._onMoveSelectedEvent('up', true),
            'calendar:resize-event-down': () => this._onMoveSelectedEvent('down', true),
            'calendar:resize-event-left': () => this._onMoveSelectedEvent('left', true),
            'calendar:resize-event-right': () => this._onMoveSelectedEvent('right', true),
          }}
        >
          {this.state.calendarListVisible && (
            <ResizableRegion
              className="calendar-source-list"
              initialWidth={this._columnWidth('CalendarSourceList', 0.186)}
              minWidth={200}
              maxWidth={Math.round(window.innerWidth * 0.4)}
              handle={ResizableRegion.Handle.Right}
              onResize={(width) =>
                AppEnv.storeColumnWidth({
                  id: 'CalendarSourceList',
                  width: width / window.innerWidth,
                })
              }
              style={{ flexDirection: 'column' }}
            >
              <div className="calendar-options">
                <div className="calendar-date-nav">{this._renderOptionsButton()}</div>
              </div>
              <ScrollRegion style={{ flex: 1 }}>
                <CalendarSourceList
                  accounts={this.state.accounts}
                  calendars={this.state.calendars}
                  disabledCalendars={this.state.disabledCalendars}
                />
              </ScrollRegion>
              <div className="calendar-mini-month">
                {this._renderDateNav()}
                <MiniMonthView
                  value={this.state.focusedMoment}
                  onChange={this._openDay}
                  dayClassName={this._miniDayClassName}
                  renderDayExtra={(day) => (
                    <DayIndicator mark={dayMark(this.state.miniEvents, day)} />
                  )}
                />
              </div>
            </ResizableRegion>
          )}
          <SearchMatchContext.Provider value={this.state.searchMatchIds}>
            {this._renderMainContent()}
          </SearchMatchContext.Provider>
        </KeyCommandsRegion>
      </CalendarMenuCommands>
    );
  }
}
