import moment from 'moment';
import { Attributes, MailboxPerspective, Thread, localized } from 'mailspring-exports';
import ThreadListStore from './thread-list-store';
import { sectionsFor } from './thread-list-sections';
import {
  SORTS,
  Sort,
  dateAttribute,
  inSections,
  sizeExpression,
  subjectExpression,
} from './thread-list-sort';

// Nido: "Jump to" scrolls the list to the first thread of a group of the current order (a day
// range, a size band, an initial, a section). It never hides threads.

// A group holds the threads whose sort key is at least `from` and below the group listed
// before it; groups go from the highest key down, and the last one (`from: null`) takes the rest.
export interface Group {
  name: string;
  from: number | string | null;
}

export interface Target {
  name: string;
  index?: number;
  section?: string;
}

const MB = 1024 * 1024;
const SIZE_GROUPS: Group[] = [
  { name: localized('Larger than 10 MB'), from: 10 * MB },
  { name: localized('1 to 10 MB'), from: MB },
  { name: localized('Smaller than 1 MB'), from: 1 },
  { name: localized('No attachments'), from: null },
];

// The subject order compares lowercased ASCII (COLLATE NOCASE): digits and most symbols sort
// before "a", accented and non-Latin initials after "z".
const SUBJECT_GROUPS: Group[] = [
  { name: localized('Other'), from: '{' },
  ...'zyxwvutsrqponmlkjihgfedcba'.split('').map((c) => ({ name: c.toUpperCase(), from: c })),
  { name: '#', from: null },
];

// Day ranges in local time, weeks from Monday, then the eleven months before this one.
export function dateGroups(now: Date): Group[] {
  const day = (days: number) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() - days).getTime();
  const sinceMonday = (now.getDay() + 6) % 7;
  const month = (back: number) => new Date(now.getFullYear(), now.getMonth() - back, 1);
  const groups: Group[] = [
    { name: localized('Today'), from: day(0) },
    { name: localized('Yesterday'), from: day(1) },
    { name: localized('This week'), from: day(sinceMonday) },
    { name: localized('Last week'), from: day(sinceMonday + 7) },
    { name: localized('This month'), from: month(0).getTime() },
  ];
  for (let back = 1; back <= 11; back++) {
    groups.push({ name: moment(month(back)).format('MMMM YYYY'), from: month(back).getTime() });
  }
  groups.push({ name: localized('Older'), from: null });
  // A range that starts no earlier than the one above it is empty (no "This week" on Monday).
  return groups.filter(
    (g, i) => g.from === null || groups.slice(0, i).every((p) => g.from < p.from)
  );
}

// `atLeast[i]` counts the threads with a key of at least `groups[i].from`. Going down the keys,
// a group starts after the threads above its upper bound; going up, after those below its
// lower bound. Empty groups are left out, and the rest follow the list's order.
export function placeGroups(
  groups: Group[],
  atLeast: number[],
  total: number,
  descending: boolean
) {
  const targets = groups
    .map((group, i) => {
      const above = i === 0 ? 0 : atLeast[i - 1];
      const below = group.from === null ? total : atLeast[i];
      return { name: group.name, size: below - above, index: descending ? above : total - below };
    })
    .filter((t) => t.size > 0)
    .map(({ name, index }) => ({ name, index }));
  return descending ? targets : targets.reverse();
}

class SqlMatcher extends Attributes.Matcher {
  sql: string;

  constructor(sql: string) {
    super(Thread.attributes.id, '=', null);
    this.sql = sql;
  }

  whereSQL() {
    return this.sql;
  }
}

function keyAtLeast(perspective: MailboxPerspective, by: Sort['by'], from: number | string) {
  if (by === 'date') {
    const column = dateAttribute(perspective).tableColumn;
    return `\`Thread\`.\`${column}\` >= ${Math.floor((from as number) / 1000)}`;
  }
  return by === 'size' ? `${sizeExpression} >= ${from}` : `${subjectExpression} >= '${from}'`;
}

export async function jumpTargets(perspective: MailboxPerspective, sort: Sort): Promise<Target[]> {
  if (inSections(sort)) {
    const threads = ThreadListStore.dataSource().itemsCurrentlyInViewMatching(() => true);
    return sectionsFor(threads as Thread[], sort).map((s) => ({ name: s.name, section: s.key }));
  }
  const query = ThreadListStore._subscription?.query();
  if (!query) return [];
  const count = (sql?: string) => {
    const q = query.clone().limit(null).offset(null).count();
    if (sql) q.where(new SqlMatcher(sql));
    return q.run() as unknown as Promise<number>;
  };
  const groups =
    sort.by === 'date' ? dateGroups(new Date()) : sort.by === 'size' ? SIZE_GROUPS : SUBJECT_GROUPS;
  const [total, ...atLeast] = await Promise.all([
    count(),
    ...groups.map((g) => (g.from === null ? 0 : count(keyAtLeast(perspective, sort.by, g.from)))),
  ]);
  return placeGroups(groups, atLeast, total, sort.dir !== SORTS[sort.by].asc);
}

// The list only knows its length as far as it has loaded (it grows while scrolling down), so
// a row further on is loaded first; the list then grows to it.
function loadThrough(index: number) {
  const dataSource = ThreadListStore.dataSource();
  if (!dataSource || dataSource.count() > index) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const done = () => {
      unlisten();
      clearTimeout(timer);
      requestAnimationFrame(() => resolve());
    };
    const unlisten = dataSource.listen(() => dataSource.count() > index && done(), null);
    const timer = setTimeout(done, 3000);
    dataSource.setRetainedRange({ start: index, end: index + 100 });
  });
}

// Puts the target's first row (or its section header) at the top of the list.
export async function jumpTo(target: Target) {
  if (target.section) {
    const header = document.getElementById(`thread-list-section-${target.section}-header`);
    header?.scrollIntoView({ block: 'start' });
    return;
  }
  await loadThrough(target.index);
  const rows = document.querySelector<HTMLElement>('.thread-list > .list-tabular .list-rows');
  const viewport = rows?.closest<HTMLElement>('.scroll-region-content');
  const count = ThreadListStore.dataSource()?.count();
  if (!rows || !viewport || !count) return;
  const rowHeight = rows.offsetHeight / count;
  const rowsTop = rows.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
  viewport.scrollTop += rowsTop + target.index * rowHeight;
}
