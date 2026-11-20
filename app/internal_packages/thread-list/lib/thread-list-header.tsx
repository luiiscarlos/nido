import React from 'react';
import {
  AccountStore,
  FocusedPerspectiveStore,
  ThreadCountsStore,
  localized,
} from 'mailspring-exports';
import ThreadListStore from './thread-list-store';

// Nido: the list header from the mockup. The folder title gets heavier with unread mail
// ("weight is state": 300 when empty, up to 750 with ten or more unread).
const weightFor = (unread: number) => 300 + Math.min(unread, 10) * 45;

function snapshot() {
  const perspective = FocusedPerspectiveStore.current();
  const accountIds: string[] = perspective.accountIds || [];
  const account = accountIds.length === 1 ? AccountStore.accountForId(accountIds[0]) : null;
  const scope = account ? account.emailAddress : localized('All Accounts');
  // While searching, the header reads "Search N" with the number of results (mockup).
  if ((perspective as { searchQuery?: string }).searchQuery !== undefined) {
    const dataSource = ThreadListStore.dataSource();
    const count = dataSource ? dataSource.count() : -1; // -1 while the total is unknown
    return { name: localized('Search'), count, weight: 400, scope };
  }
  const unread = perspective.unreadCount ? perspective.unreadCount() || 0 : 0;
  return { name: perspective.name || '', count: unread, weight: weightFor(unread), scope };
}

export default function ThreadListHeader() {
  const [state, setState] = React.useState(snapshot);
  React.useEffect(() => {
    const update = () => setState(snapshot());
    // The result count arrives through the list's data source, which is replaced on every
    // perspective change, so the header re-subscribes to the current one.
    let unlistenData: (() => void) | null = null;
    const attach = () => {
      if (unlistenData) unlistenData();
      const dataSource = ThreadListStore.dataSource();
      unlistenData = dataSource ? dataSource.listen(update, null) : null;
      update();
    };
    attach();
    const unsubscribers = [
      FocusedPerspectiveStore.listen(update),
      ThreadCountsStore.listen(update),
      ThreadListStore.listen(attach),
    ];
    return () => {
      unsubscribers.forEach((unsubscribe) => unsubscribe());
      if (unlistenData) unlistenData();
    };
  }, []);

  return (
    <div className="thread-list-header">
      <h2 style={{ fontWeight: state.weight }}>{state.name}</h2>
      {state.count >= 0 && (
        <span className={`thread-list-header-count${state.count ? '' : ' zero'}`}>
          {state.count}
        </span>
      )}
      <span className="thread-list-header-scope">{state.scope}</span>
    </div>
  );
}
ThreadListHeader.displayName = 'ThreadListHeader';
