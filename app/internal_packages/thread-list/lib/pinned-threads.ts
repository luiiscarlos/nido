import { Thread } from 'mailspring-exports';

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
