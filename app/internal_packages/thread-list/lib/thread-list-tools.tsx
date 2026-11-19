import React from 'react';
import { Actions, Thread, TaskFactory, localized } from 'mailspring-exports';
import ThreadListStore from './thread-list-store';

// Nido: "Select" (left) and "Filter" (right) under the search field. Selection reuses the
// list's own selection model; filters are search tokens the search engine already parses.
const SearchStore = () => require('../../thread-search/lib/search-store').default;

const FILTERS: [string, string][] = [
  ['is:unread', localized('Unread')],
  ['has:attachment', localized('Attachments')],
];

const inView = (match: (t: Thread) => boolean = () => true) => {
  const dataSource = ThreadListStore.dataSource();
  return dataSource ? (dataSource.itemsCurrentlyInViewMatching(match) as Thread[]) : [];
};

const popup = (template: Electron.MenuItemConstructorOptions[]) => {
  const { Menu } = require('@electron/remote');
  Menu.buildFromTemplate(template).popup({});
};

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
      <button
        type="button"
        className="thread-list-tools-more"
        aria-label={localized('Selection options')}
        disabled={total === 0}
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
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M4.5 6.5L8 10l3.5-3.5" />
        </svg>
      </button>
      <button
        type="button"
        className="thread-list-tools-filter"
        aria-haspopup="menu"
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
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M2 3.5h12M4.5 8h7M7 12.5h2" />
        </svg>
        {localized('Filter')}
        {active > 0 && <span className="thread-list-tools-count">{active}</span>}
      </button>
    </div>
  );
}
ThreadListTools.displayName = 'ThreadListTools';
