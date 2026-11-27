import React from 'react';
import classnames from 'classnames';
import { Pin } from 'lucide-react';
import {
  Actions,
  DatabaseStore,
  DOMUtils,
  FocusedContentStore,
  FocusedPerspectiveStore,
  Message,
  Rx,
  Thread,
  WorkspaceStore,
  localized,
} from 'mailspring-exports';
import * as ThreadListColumns from './thread-list-columns';
import ThreadListContextMenu from './thread-list-context-menu';
import { threadAriaLabel } from './thread-list-aria-utils';
import { PIN_MAX, isInInbox, onPinnedChange, pinnedIds, unpin } from './pinned-threads';

function useStore<T>(read: () => T, listen: (cb: () => void) => () => void): T {
  const [value, setValue] = React.useState(read);
  React.useEffect(() => listen(() => setValue(read())), []);
  return value;
}

// Nido: the pinned block above the Inbox list. Pinned threads also stay in their place by
// date in the list below; a thread that leaves the Inbox is unpinned here.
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
      // The row columns read `__messages` (participants, draft and attachment icons), which
      // the list's data source joins in; a thread change re-runs this query.
      const messages = await DatabaseStore.findAll<Message>(Message, {
        threadId: live.map((t) => t.id),
      });
      if (cancelled || run !== latest) return;
      setThreads(
        live.map((t) =>
          Object.assign(t.clone(), { __messages: messages.filter((m) => m.threadId === t.id) })
        )
      );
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

  const height =
    WorkspaceStore.layoutMode() === 'split'
      ? DOMUtils.getWorkspaceCssNumberProperty('thread-list-item-height-narrow', 85)
      : DOMUtils.getWorkspaceCssNumberProperty('thread-list-item-height-oneline', 44);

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
        <div
          key={thread.id}
          className={classnames('list-item list-tabular-item', {
            unread: thread.unread,
            focused: thread.id === focusedId,
          })}
          style={{ height }}
          role="button"
          tabIndex={0}
          aria-label={threadAriaLabel(thread)}
          onClick={() => Actions.setFocus({ collection: 'thread', item: thread })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') Actions.setFocus({ collection: 'thread', item: thread });
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            new ThreadListContextMenu({
              threadIds: [thread.id],
              accountIds: [thread.accountId],
            }).displayMenu();
          }}
        >
          {ThreadListColumns.Narrow.map((column) => (
            <div
              key={column.name}
              style={{ flex: column.flex, width: column.width }}
              className={`list-column list-column-${column.name}`}
            >
              {column.resolver(thread, null)}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
ThreadListPinned.displayName = 'ThreadListPinned';
