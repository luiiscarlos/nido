import React from 'react';
import { localized, Actions, TaskFactory, ExtensionRegistry } from 'mailspring-exports';
import { ThreadWithMessagesMetadata } from './types';

function nonDraftMessages(thread: ThreadWithMessagesMetadata) {
  const msgs = thread.__messages;
  if (!msgs || !(msgs instanceof Array)) {
    return [];
  }
  return msgs.filter((m) => m.id && !m.draft);
}

// The thread's state beside the sender: unread dot, replied or forwarded. Starring has its own
// button (ThreadListStar) below it.
function iconClassNames(thread: ThreadWithMessagesMetadata) {
  if (!thread) {
    return 'thread-icon-none';
  }

  const extensionIconClassNames = ExtensionRegistry.ThreadList.extensions()
    .filter((ext) => ext.cssClassNamesForThreadListIcon != null)
    .reduce((prev, ext) => prev + ' ' + ext.cssClassNamesForThreadListIcon(thread), '')
    .trim();
  if (extensionIconClassNames.length > 0) {
    return extensionIconClassNames;
  }

  if (thread.unread) {
    return 'thread-icon-unread';
  }

  const msgs = nonDraftMessages(thread);
  const last = msgs[msgs.length - 1];

  if (msgs.length > 1 && (last.from[0] != null ? last.from[0].isMe() : undefined)) {
    return last.isForwarded() ? 'thread-icon-forwarded' : 'thread-icon-replied';
  }

  return 'thread-icon-none';
}

const ThreadListIcon: React.FC<{ thread: ThreadWithMessagesMetadata }> = React.memo(
  ({ thread }) => <div className={`thread-icon ${iconClassNames(thread)}`} />,
  (prev, next) => prev.thread === next.thread
);
ThreadListIcon.displayName = 'ThreadListIcon';

export const ThreadListStar: React.FC<{ thread: ThreadWithMessagesMetadata }> = React.memo(
  ({ thread }) => {
    const starred = thread && thread.starred;
    const ariaLabel = starred ? localized('Unstar') : localized('Star');

    const onToggleStar = (event: React.MouseEvent | React.KeyboardEvent) => {
      Actions.queueTask(
        TaskFactory.taskForInvertingStarred({
          threads: [thread],
          source: 'Thread List Icon',
        })
      );
      event.stopPropagation();
    };

    const onKeyDown = (event: React.KeyboardEvent) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onToggleStar(event);
      }
    };

    return (
      <div
        className={`thread-list-star${starred ? ' active' : ''}`}
        role="button"
        tabIndex={-1}
        aria-label={ariaLabel}
        aria-pressed={starred || false}
        title={ariaLabel}
        onClick={onToggleStar}
        onKeyDown={onKeyDown}
      />
    );
  },
  (prev, next) => prev.thread === next.thread
);
ThreadListStar.displayName = 'ThreadListStar';

export default ThreadListIcon;
