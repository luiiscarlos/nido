import React from 'react';
import { Tag } from 'lucide-react';
import { EmptyListState, ScrollRegion } from 'mailspring-component-kit';
import {
  FocusedContentStore,
  FocusedPerspectiveStore,
  Thread,
  localized,
} from 'mailspring-exports';
import ThreadListStore from './thread-list-store';
import ThreadRow, { useStore } from './thread-row';
import ThreadListPinned from './thread-list-pinned';
import { SORT_KEY, sortFor } from './thread-list-sort';

// shortcut: draws about the newest LIMIT threads (the range adds some padding) without
// virtualization; upgrade to a windowed list if label sorting is used on much larger mailboxes.
const LIMIT = 500;

interface Section {
  name: string;
  threads: Thread[];
}

// Sections by user label (a thread with several labels sits in each), ordered by their newest
// thread; inside, threads by subject in the chosen direction. "No label" goes last.
export function sectionsByLabel(newestFirst: Thread[], dir: 0 | 1): Section[] {
  const byName = new Map<string, Thread[]>();
  const none: Thread[] = [];
  for (const thread of newestFirst) {
    const names = (thread.labels || []).filter((l) => !l.role).map((l) => l.displayName);
    if (!names.length) none.push(thread);
    for (const name of new Set(names)) {
      byName.set(name, [...(byName.get(name) || []), thread]);
    }
  }
  const sections = [...byName].map(([name, threads]) => ({ name, threads }));
  if (none.length) sections.push({ name: localized('No label'), threads: none });
  const bySubject = (a: Thread, b: Thread) =>
    (a.subject || '').trim().localeCompare((b.subject || '').trim(), undefined, {
      sensitivity: 'base',
    });
  for (const section of sections) {
    section.threads.sort((a, b) => (dir === 0 ? bySubject(a, b) : bySubject(b, a)));
  }
  return sections;
}

// The rows come from the list's own data source (newest first, messages joined), so Select,
// Mark all as read and the selection work as they do in the regular list.
export default function ThreadListByLabel() {
  const perspective = FocusedPerspectiveStore.current();
  const dir = useStore(
    () => sortFor(perspective).dir,
    (cb) => {
      const sub = AppEnv.config.onDidChange(SORT_KEY, cb);
      return () => sub.dispose();
    }
  );
  const focusedId = useStore(
    () => FocusedContentStore.focusedId('thread'),
    (cb) => FocusedContentStore.listen(cb)
  );
  const dataSource = ThreadListStore.dataSource();
  const [, rerender] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => {
    dataSource.setRetainedRange({ start: 0, end: LIMIT });
    return dataSource.listen(rerender, null);
  }, [dataSource]);

  const threads = dataSource.loaded()
    ? (dataSource.itemsCurrentlyInViewMatching(() => true) as Thread[])
    : null;
  const selectedIds = dataSource.selection.ids();

  if (threads && threads.length === 0) {
    return <EmptyListState visible />;
  }
  return (
    <ScrollRegion className="thread-list thread-list-narrow list-tabular list-container thread-list-by-label">
      <ThreadListPinned />
      {sectionsByLabel(threads || [], dir).map((section) => (
        <div key={section.name} role="group" aria-label={section.name}>
          <div className="thread-list-section-header" role="heading" aria-level={3}>
            <Tag size={13} strokeWidth={1.6} aria-hidden="true" />
            {section.name}
            <span>{section.threads.length}</span>
          </div>
          {section.threads.map((thread) => (
            <ThreadRow
              key={thread.id}
              thread={thread}
              focused={thread.id === focusedId}
              selected={selectedIds.includes(thread.id)}
            />
          ))}
        </div>
      ))}
      {threads && threads.length >= LIMIT && (
        <div className="thread-list-by-label-limit">
          {localized('Showing the %@ most recent conversations', threads.length)}
        </div>
      )}
    </ScrollRegion>
  );
}
