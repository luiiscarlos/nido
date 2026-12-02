import React from 'react';
import { Pin } from 'lucide-react';
import {
  DatabaseStore,
  FocusedContentStore,
  FocusedPerspectiveStore,
  Rx,
  Thread,
  localized,
} from 'mailspring-exports';
import ThreadRow, { useStore, withMessages } from './thread-row';
import { PIN_MAX, isInInbox, onPinnedChange, pinnedIds, unpin } from './pinned-threads';

// Nido: the pinned block at the top of the Inbox list, scrolling with its rows. Pinned threads
// also stay in their place by date below; a thread that leaves the Inbox is unpinned here.
export default function ThreadListPinned() {
  const ids = useStore(pinnedIds, (cb) => {
    const d = onPinnedChange(cb);
    return () => d.dispose();
  });
  const perspective = useStore(
    () => FocusedPerspectiveStore.current(),
    (cb) => FocusedPerspectiveStore.listen(cb)
  );
  const focusedId = useStore(
    () => FocusedContentStore.focusedId('thread'),
    (cb) => FocusedContentStore.listen(cb)
  );
  const [threads, setThreads] = React.useState<Thread[]>([]);

  const key = ids.join(',');
  React.useEffect(() => {
    if (!ids.length) {
      setThreads([]);
      return undefined;
    }
    let cancelled = false;
    // Each emission fetches messages on its own; only the latest may set the rows.
    let latest = 0;
    const sub = Rx.Observable.fromQuery(
      DatabaseStore.findAll<Thread>(Thread).where(Thread.attributes.id.in(ids))
    ).subscribe(async (found: Thread[]) => {
      const run = ++latest;
      const live = ids.map((id) => found.find((t) => t.id === id)).filter((t) => t && isInInbox(t));
      unpin(ids.filter((id) => !live.some((t) => t.id === id)));
      const rows = await withMessages(live);
      if (cancelled || run !== latest) return;
      setThreads(rows);
    });
    return () => {
      cancelled = true;
      sub.dispose();
    };
  }, [key]);

  const accountIds: string[] = perspective.accountIds || [];
  const shown = perspective.isInbox()
    ? threads.filter((t) => accountIds.includes(t.accountId))
    : [];
  if (!shown.length) return null;

  return (
    <div
      className="thread-list thread-list-narrow list-tabular thread-list-pinned"
      role="group"
      aria-label={localized('Pinned')}
    >
      <div className="thread-list-pinned-header">
        <Pin size={13} strokeWidth={1.6} aria-hidden="true" />
        {localized('Pinned')}
        <span>{`${shown.length} / ${PIN_MAX}`}</span>
      </div>
      {shown.map((thread) => (
        <ThreadRow
          key={thread.id}
          thread={thread}
          focused={thread.id === focusedId}
          selected={false}
        />
      ))}
    </div>
  );
}
ThreadListPinned.displayName = 'ThreadListPinned';
