import React from 'react';
import classnames from 'classnames';
import { ChevronRight, Flag, Tag } from 'lucide-react';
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
import {
  COLLAPSED_KEY,
  SORT_KEY,
  Sort,
  collapsedSections,
  sortFor,
  toggleSection,
} from './thread-list-sort';

// shortcut: draws about the newest LIMIT threads (the range adds some padding) without
// virtualization; upgrade to a windowed list if sections are used on much larger mailboxes.
const LIMIT = 500;

interface Section {
  key: string;
  name: string;
  icon: typeof Tag;
  threads: Thread[];
}

const bySubject = (a: Thread, b: Thread) =>
  (a.subject || '').trim().localeCompare((b.subject || '').trim(), undefined, {
    sensitivity: 'base',
  });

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
  const sections = [...byName].map(([name, threads]) => ({
    key: `label:${name}`,
    name,
    icon: Tag,
    threads,
  }));
  if (none.length) {
    sections.push({ key: 'no-label', name: localized('No label'), icon: Tag, threads: none });
  }
  for (const section of sections) {
    section.threads.sort((a, b) => (dir === 0 ? bySubject(a, b) : bySubject(b, a)));
  }
  return sections;
}

// "Flagged" is Gmail's Important (Starred and Flagged are the same IMAP flag). Threads stay
// newest first; the direction only puts the flagged section on top or at the bottom.
export function sectionsByFlag(newestFirst: Thread[], dir: 0 | 1): Section[] {
  const isFlagged = (t: Thread) => (t.categories || []).some((c) => c.role === 'important');
  const sections = [
    {
      key: 'flagged',
      name: localized('Flagged'),
      icon: Flag,
      threads: newestFirst.filter(isFlagged),
    },
    {
      key: 'not-flagged',
      name: localized('Not flagged'),
      icon: Flag,
      threads: newestFirst.filter((t) => !isFlagged(t)),
    },
  ].filter((section) => section.threads.length);
  return dir === 0 ? sections : sections.reverse();
}

export const sectionsFor = (threads: Thread[], sort: Sort) =>
  sort.by === 'flag' ? sectionsByFlag(threads, sort.dir) : sectionsByLabel(threads, sort.dir);

const onConfigChange = (key: string) => (cb: () => void) => {
  const sub = AppEnv.config.onDidChange(key, cb);
  return () => sub.dispose();
};

// The list in sections, for the label and flag orders. Each section folds shut from its header,
// remembered per mailbox. The rows come from the list's own data source (newest first, messages
// joined), so Select, Mark all as read and the selection work as in the regular list.
export default function ThreadListSections() {
  const perspective = FocusedPerspectiveStore.current();
  const sort = useStore(() => sortFor(perspective), onConfigChange(SORT_KEY));
  const collapsed = useStore(() => collapsedSections(perspective), onConfigChange(COLLAPSED_KEY));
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
    <ScrollRegion className="thread-list thread-list-narrow list-tabular list-container thread-list-sections">
      <ThreadListPinned />
      {sectionsFor(threads || [], sort).map((section) => {
        const open = !collapsed.includes(section.key);
        const id = `thread-list-section-${section.key}`;
        return (
          <div
            key={section.key}
            className="thread-list-section"
            role="group"
            aria-labelledby={`${id}-header`}
          >
            <button
              type="button"
              id={`${id}-header`}
              className={classnames('thread-list-section-header', { open })}
              aria-expanded={open}
              aria-controls={id}
              onClick={() => toggleSection(perspective, section.key)}
            >
              <ChevronRight
                className="thread-list-section-chevron"
                size={14}
                strokeWidth={1.6}
                aria-hidden="true"
              />
              <section.icon size={13} strokeWidth={1.6} aria-hidden="true" />
              <span className="thread-list-section-name">{section.name}</span>
              <span className="thread-list-section-count">{section.threads.length}</span>
            </button>
            <div id={id} className={classnames('collapsible', { closed: !open })}>
              {/* Closed rows stay mounted for the height animation; inert keeps them out of
                  the tab order and away from screen readers. */}
              <div {...(open ? {} : { inert: '' })}>
                {section.threads.map((thread) => (
                  <ThreadRow
                    key={thread.id}
                    thread={thread}
                    focused={thread.id === focusedId}
                    selected={selectedIds.includes(thread.id)}
                  />
                ))}
              </div>
            </div>
          </div>
        );
      })}
      {threads && threads.length >= LIMIT && (
        <div className="thread-list-sections-limit">
          {localized('Showing the %@ most recent conversations', threads.length)}
        </div>
      )}
    </ScrollRegion>
  );
}
