import React from 'react';
import {
  ArrowDownToLine,
  ArrowDownWideNarrow,
  ArrowUpDown,
  ArrowUpNarrowWide,
  ChevronDown,
  ListFilter,
} from 'lucide-react';
import {
  Actions,
  FocusedPerspectiveStore,
  MailboxPerspective,
  Thread,
  TaskFactory,
  localized,
} from 'mailspring-exports';
import ThreadListStore from './thread-list-store';
import { SORTS, SortBy, setSort, sortFor } from './thread-list-sort';
import { jumpTargets, jumpTo } from './thread-list-jump';

// Nido: "Select" (left), the order and "Filter" (right) under the search field. Selection reuses the
// list's own selection model; filters are search tokens the search engine already parses.
const SearchStore = () => require('../../thread-search/lib/search-store').default;

export const FILTERS: [string, string][] = [
  ['is:unread', localized('Unread')],
  ['has:attachment', localized('Attachments')],
];

const inView = (match: (t: Thread) => boolean = () => true) => {
  const dataSource = ThreadListStore.dataSource();
  return dataSource ? (dataSource.itemsCurrentlyInViewMatching(match) as Thread[]) : [];
};

const popup = (
  template: (Electron.MenuItemConstructorOptions & { heading?: boolean })[],
  options = {}
) => {
  require('mailspring-component-kit').NidoMenu.buildFromTemplate(template).popup(options);
};

// The order menu stays open while choosing, so it is rebuilt from the saved sort after each pick.
const sortMenu = (perspective: MailboxPerspective) => {
  const sort = sortFor(perspective);
  return [
    { label: localized('Sort by'), heading: true },
    ...(Object.keys(SORTS) as SortBy[]).map((by) => ({
      label: SORTS[by].name,
      type: 'radio' as const,
      checked: by === sort.by,
      keepOpen: true,
      click: () => setSort(perspective, { by, dir: by === sort.by ? sort.dir : 0 }),
    })),
    { type: 'separator' as const },
    { label: localized('Order'), heading: true },
    ...SORTS[sort.by].dirs.map((label, dir: 0 | 1) => ({
      label,
      type: 'radio' as const,
      checked: dir === sort.dir,
      keepOpen: true,
      click: () => setSort(perspective, { by: sort.by, dir }),
    })),
  ];
};

// About ten rows; the letters of the subject order would otherwise fill the window.
const JUMP_MENU_HEIGHT = 360;

const select = (match: (t: Thread) => boolean) =>
  ThreadListStore.dataSource().selection.set(inView(match));

const markAllRead = () => {
  const threads = inView((t) => t.unread);
  if (threads.length === 0) return;
  Actions.queueTask(
    TaskFactory.taskForSettingUnread({ threads, unread: false, source: 'Thread List Tools' })
  );
};

const toggleFilter = (token: string) => {
  const query: string = SearchStore().query() || '';
  const next = query.includes(token)
    ? query.replace(token, '').replace(/\s+/g, ' ').trim()
    : `${query} ${token}`.trim();
  Actions.searchQuerySubmitted(next);
};

export default function ThreadListTools() {
  const [, rerender] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => {
    // The store only fires when the data source is replaced; the data source itself fires
    // when threads load or the selection changes, so follow both.
    let unlistenSource = () => {};
    const follow = () => {
      unlistenSource();
      const source = ThreadListStore.dataSource();
      unlistenSource = source ? source.listen(rerender, null) : () => {};
      rerender();
    };
    follow();
    const unsubscribers = [ThreadListStore.listen(follow), SearchStore().listen(rerender)];
    return () => {
      unlistenSource();
      unsubscribers.forEach((unsubscribe) => unsubscribe());
    };
  }, []);

  const dataSource = ThreadListStore.dataSource();
  const total = inView().length;
  const picked = dataSource ? dataSource.selection.count() : 0;
  const query: string = SearchStore().query() || '';
  const active = FILTERS.filter(([token]) => query.includes(token)).length;
  const perspective = FocusedPerspectiveStore.current();
  const sort = sortFor(perspective);
  const order = SORTS[sort.by];
  const DirIcon = sort.dir === order.asc ? ArrowUpNarrowWide : ArrowDownWideNarrow;

  return (
    <div className="thread-list-tools">
      <label className="thread-list-tools-select">
        <input
          type="checkbox"
          disabled={total === 0}
          checked={total > 0 && picked === total}
          ref={(el) => el && (el.indeterminate = picked > 0 && picked < total)}
          onChange={() => (picked === total ? dataSource.selection.clear() : select(() => true))}
        />
        {picked > 1 ? localized('%@ selected', picked) : localized('Select')}
      </label>
      {/* The selection menu only makes sense once something is selected. */}
      {picked > 0 && (
        <button
          type="button"
          className="thread-list-tools-more"
          aria-label={localized('Selection options')}
          onClick={() =>
            popup([
              { label: localized('Read'), click: () => select((t) => !t.unread) },
              { label: localized('Unread'), click: () => select((t) => t.unread) },
              { label: localized('Starred'), click: () => select((t) => t.starred) },
              { label: localized('Unstarred'), click: () => select((t) => !t.starred) },
              { type: 'separator' },
              { label: localized('Mark All as %@', localized('Read')), click: markAllRead },
              { label: localized('Clear Selection'), click: () => dataSource.selection.clear() },
            ])
          }
        >
          <ChevronDown size={14} strokeWidth={1.6} aria-hidden="true" />
        </button>
      )}
      <button
        type="button"
        className="thread-list-tools-jump"
        aria-haspopup="menu"
        aria-label={localized('Jump to')}
        title={localized('Jump to')}
        disabled={total === 0}
        onClick={async () => {
          const NidoMenu = require('mailspring-component-kit').NidoMenu;
          if (NidoMenu.pressClosedMenu()) return;
          const targets = await jumpTargets(perspective, sort);
          popup(
            [
              { label: localized('Jump to'), heading: true },
              ...targets.map((target) => ({ label: target.name, click: () => jumpTo(target) })),
            ],
            { maxHeight: JUMP_MENU_HEIGHT }
          );
        }}
      >
        <ArrowDownToLine size={14} strokeWidth={1.6} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="thread-list-tools-filter"
        aria-haspopup="menu"
        aria-label={localized('Filter')}
        title={localized('Filter')}
        onClick={() =>
          popup(
            FILTERS.map(([token, label]) => ({
              label,
              type: 'checkbox',
              checked: query.includes(token),
              click: () => toggleFilter(token),
            }))
          )
        }
      >
        <ListFilter size={14} strokeWidth={1.6} aria-hidden="true" />
        {active > 0 && <span className="thread-list-tools-count">{active}</span>}
      </button>
      <button
        type="button"
        className="thread-list-tools-dir"
        aria-label={`${order.dirs[sort.dir]}. ${localized('Change to %@', order.dirs[1 - sort.dir])}`}
        title={order.dirs[sort.dir]}
        onClick={() => setSort(perspective, { by: sort.by, dir: sort.dir ? 0 : 1 })}
      >
        <DirIcon size={14} strokeWidth={1.6} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="thread-list-tools-sort"
        aria-haspopup="menu"
        aria-label={localized('Sort by %@', order.name)}
        onClick={() =>
          require('mailspring-component-kit')
            .NidoMenu.buildFromTemplate(sortMenu(perspective))
            .popup({ refresh: () => sortMenu(perspective) })
        }
      >
        <ArrowUpDown size={14} strokeWidth={1.6} aria-hidden="true" />
        {order.name}
        <ChevronDown size={12} strokeWidth={1.6} aria-hidden="true" />
      </button>
    </div>
  );
}
ThreadListTools.displayName = 'ThreadListTools';
