import React from 'react';
import {
  AccountStore,
  FocusedPerspectiveStore,
  ThreadCountsStore,
  MailboxPerspective,
  localized,
} from 'mailspring-exports';
import ThreadListStore from './thread-list-store';
import { FILTERS } from './thread-list-tools';

// Nido: the list header from the mockup. The folder title gets heavier with unread mail
// ("weight is state": 300 when empty, up to 750 with ten or more unread).
const weightFor = (unread: number) => 300 + Math.min(unread, 10) * 45;

type Counts = { total: number; unread: number } | null;

// Counts run on the list's own query so they match what the list shows, filters included.
async function countThreads(): Promise<Counts> {
  const query = ThreadListStore._subscription?.query();
  if (!query) return null;
  const count = (unreadOnly: boolean) => {
    const q = query.clone().limit(null).offset(null).count();
    if (unreadOnly) q.where({ unread: true });
    return q.run() as unknown as Promise<number>;
  };
  const [total, unread] = await Promise.all([count(false), count(true)]);
  return { total, unread };
}

function snapshot(counts: Counts) {
  const perspective = FocusedPerspectiveStore.current() as MailboxPerspective & {
    searchQuery?: string;
    sourcePerspective?: MailboxPerspective;
  };
  const accountIds: string[] = perspective.accountIds || [];
  const account = accountIds.length === 1 ? AccountStore.accountForId(accountIds[0]) : null;
  const scope = account ? account.emailAddress : localized('All Accounts');

  // Filters are search tokens: with nothing else typed the title stays the mailbox's name.
  const query = perspective.searchQuery;
  const filters = query === undefined ? [] : FILTERS.filter(([token]) => query.includes(token));
  const typed = filters.reduce((q, [token]) => q.replace(token, ''), query || '').trim();
  const name = typed ? localized('Search') : (perspective.sourcePerspective || perspective).name;

  // "Attachments · 12 messages, 3 unread"
  const tally = [];
  if (counts) {
    tally.push(
      counts.total === 1 ? localized('1 message') : localized('%@ messages', counts.total)
    );
    if (counts.unread) tally.push(localized('%@ unread', counts.unread));
  }
  const labels =
    filters.length || typed ? filters.map(([, label]) => label) : [localized('All mail')];
  const meta = [...labels, tally.join(', ')].filter(Boolean);
  const unread = counts ? counts.unread : 0;
  return { name: name || '', meta: meta.join(' · '), weight: weightFor(unread), scope };
}

export default function ThreadListHeader() {
  const [counts, setCounts] = React.useState<Counts>(null);
  const [, rerender] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => {
    // Recounting on every list update would query the database while scrolling, so counts
    // follow the stored thread counts and changes of the list's query (a search replaces
    // its query after the subscription exists).
    let latest = 0;
    let counted = null;
    const recount = () => {
      const call = ++latest;
      counted = ThreadListStore._subscription?.query();
      countThreads().then((next) => call === latest && setCounts(next));
    };
    const recountIfQueryChanged = () => {
      if (ThreadListStore._subscription?.query() !== counted) recount();
    };
    let unlistenData = () => {};
    const follow = () => {
      unlistenData();
      const dataSource = ThreadListStore.dataSource();
      unlistenData = dataSource ? dataSource.listen(recountIfQueryChanged, null) : () => {};
      recount();
    };
    follow();
    const unsubscribers = [
      FocusedPerspectiveStore.listen(rerender),
      ThreadCountsStore.listen(recount),
      ThreadListStore.listen(follow),
    ];
    return () => {
      unlistenData();
      unsubscribers.forEach((unsubscribe) => unsubscribe());
    };
  }, []);

  const state = snapshot(counts);
  return (
    <div className="thread-list-header">
      <h2 style={{ fontWeight: state.weight }}>{state.name}</h2>
      {state.meta && <span className="thread-list-header-meta">{state.meta}</span>}
      <span className="thread-list-header-scope">{state.scope}</span>
    </div>
  );
}
ThreadListHeader.displayName = 'ThreadListHeader';
