import { DatabaseStore, Thread, UndoRedoStore, localized } from 'mailspring-exports';
import { Pin } from 'lucide-react';

// Nido: up to three threads pinned above the Inbox. They live in the local config (never
// synced); the first id is the one pinned longest, so it is dropped when a fourth is pinned.
export const PINNED_KEY = 'nido.pinnedThreadIds';
export const PIN_MAX = 3;

export const pinnedIds = (): string[] => AppEnv.config.get(PINNED_KEY) || [];

export const isPinned = (threadId: string) => pinnedIds().includes(threadId);

// Only Inbox threads can be pinned: the block sits above the Inbox and a thread leaves it
// (archive, trash, spam, move, snooze) by losing its inbox folder or label.
export const isInInbox = (thread: Thread) =>
  (thread.categories || []).some((c) => c.role === 'inbox');

export function togglePinned(threadId: string) {
  const ids = pinnedIds();
  AppEnv.config.set(
    PINNED_KEY,
    ids.includes(threadId)
      ? ids.filter((id) => id !== threadId)
      : [...ids, threadId].slice(-PIN_MAX)
  );
}

export function unpin(threadIds: string[]) {
  const ids = pinnedIds();
  const rest = ids.filter((id) => !threadIds.includes(id));
  if (rest.length !== ids.length) AppEnv.config.set(PINNED_KEY, rest);
}

export const onPinnedChange = (callback: () => void): { dispose: () => void } =>
  AppEnv.config.onDidChange(PINNED_KEY, callback);

// What the pin button and the context menu do: toggle, then say so in the undo toast,
// naming the thread that was let go when a fourth pin pushed the oldest out.
export async function pinOrUnpin(threadId: string) {
  const before = pinnedIds();
  togglePinned(threadId);
  const after = pinnedIds();
  const dropped = before.find((id) => id !== threadId && !after.includes(id));
  let description = before.includes(threadId) ? localized('Unpinned') : localized('Pinned');
  if (dropped) {
    const thread = await DatabaseStore.find<Thread>(Thread, dropped);
    const subject = (thread && thread.subject) || localized('(No Subject)');
    description = localized('Pinned. Unpinned “%@” (limit %@)', subject, PIN_MAX);
  }
  UndoRedoStore._onQueueBlock({
    tasks: [],
    description,
    do: () => AppEnv.config.set(PINNED_KEY, after),
    undo: () => AppEnv.config.set(PINNED_KEY, before),
  });
}

// The reader's More menu row (message-controls.tsx, role MessageActionMenuItem).
export const PinMenuItem = {
  displayName: 'PinMenuItem',
  getMenuItem: ({ thread }: { thread: Thread }) =>
    isInInbox(thread)
      ? {
          label: isPinned(thread.id) ? localized('Unpin') : localized('Pin to Top'),
          icon: Pin,
          click: () => pinOrUnpin(thread.id),
        }
      : null,
};
