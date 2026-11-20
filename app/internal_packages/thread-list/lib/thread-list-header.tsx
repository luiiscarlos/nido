import React from 'react';
import {
  AccountStore,
  FocusedPerspectiveStore,
  ThreadCountsStore,
  localized,
} from 'mailspring-exports';

// Nido: the list header from the mockup. The folder title gets heavier with unread mail
// ("weight is state": 300 when empty, up to 750 with ten or more unread).
const weightFor = (unread: number) => 300 + Math.min(unread, 10) * 45;

function snapshot() {
  const perspective = FocusedPerspectiveStore.current();
  const accountIds: string[] = perspective.accountIds || [];
  const account = accountIds.length === 1 ? AccountStore.accountForId(accountIds[0]) : null;
  return {
    name: perspective.name || '',
    unread: perspective.unreadCount ? perspective.unreadCount() || 0 : 0,
    scope: account ? account.emailAddress : localized('All Accounts'),
  };
}

export default function ThreadListHeader() {
  const [state, setState] = React.useState(snapshot);
  React.useEffect(() => {
    const update = () => setState(snapshot());
    const unsubscribers = [FocusedPerspectiveStore.listen(update), ThreadCountsStore.listen(update)];
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, []);

  return (
    <div className="thread-list-header">
      <h2 style={{ fontWeight: weightFor(state.unread) }}>{state.name}</h2>
      <span className={`thread-list-header-count${state.unread ? '' : ' zero'}`}>
        {state.unread}
      </span>
      <span className="thread-list-header-scope">{state.scope}</span>
    </div>
  );
}
ThreadListHeader.displayName = 'ThreadListHeader';
