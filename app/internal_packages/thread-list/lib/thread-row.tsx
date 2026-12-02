import React from 'react';
import classnames from 'classnames';
import {
  Actions,
  DatabaseStore,
  DOMUtils,
  FocusedContentStore,
  Message,
  Thread,
  WorkspaceStore,
} from 'mailspring-exports';
import * as ThreadListColumns from './thread-list-columns';
import ThreadListContextMenu from './thread-list-context-menu';
import ThreadListStore from './thread-list-store';
import { threadAriaLabel } from './thread-list-aria-utils';

// Nido: a thread row drawn outside the virtualized list (pinned block, label sections), with
// the list's own columns. Click opens it; Ctrl/Cmd-click adds it to the list's selection.

export function useStore<T>(read: () => T, listen: (cb: () => void) => () => void): T {
  const [value, setValue] = React.useState(read);
  React.useEffect(() => listen(() => setValue(read())), []);
  return value;
}

export const rowHeight = () =>
  WorkspaceStore.layoutMode() === 'split'
    ? DOMUtils.getWorkspaceCssNumberProperty('thread-list-item-height-narrow', 85)
    : DOMUtils.getWorkspaceCssNumberProperty('thread-list-item-height-oneline', 44);

// The row columns read `__messages` (participants, draft and attachment icons), which the list's
// data source joins in; rows drawn here join them themselves.
export async function withMessages(threads: Thread[]) {
  const messages = await DatabaseStore.findAll<Message>(Message, {
    threadId: threads.map((t) => t.id),
  });
  return threads.map((t) =>
    Object.assign(t.clone(), { __messages: messages.filter((m) => m.threadId === t.id) })
  );
}

export default function ThreadRow({
  thread,
  focused,
  selected,
}: {
  thread: Thread;
  focused: boolean;
  selected: boolean;
}) {
  const open = () => Actions.setFocus({ collection: 'thread', item: thread });
  return (
    <div
      className={classnames('list-item list-tabular-item', {
        unread: thread.unread,
        focused,
        selected,
      })}
      style={{ height: rowHeight() }}
      role="button"
      tabIndex={0}
      aria-label={threadAriaLabel(thread)}
      aria-pressed={selected}
      onClick={(e) => {
        const dataSource = ThreadListStore.dataSource();
        if ((e.ctrlKey || e.metaKey) && dataSource) {
          // The open thread joins the selection, as Ctrl+click in the plain list does.
          const opened = FocusedContentStore.focused('thread');
          if (opened && dataSource.selection.count() === 0) dataSource.selection.add(opened);
          dataSource.selection.toggle(thread);
        } else {
          open();
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') open();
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
  );
}
