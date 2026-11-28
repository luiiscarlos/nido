import { Attributes, MailboxPerspective, Thread, localized } from 'mailspring-exports';

// Nido: how the thread list is ordered, remembered per mailbox in the local config. Each order
// names its two directions; `asc` is the index of the ascending one (for the toggle's icon).
// Label and flag orders draw the list in sections (thread-list-sections.tsx).
export type SortBy = 'date' | 'label' | 'flag' | 'size' | 'subject';
export interface Sort {
  by: SortBy;
  dir: 0 | 1;
}

export const SORT_KEY = 'nido.threadListSort';
export const COLLAPSED_KEY = 'nido.threadListCollapsed';
const DEFAULT: Sort = { by: 'date', dir: 0 };

export const SORTS: { [by in SortBy]: { name: string; menu: string; dirs: string[]; asc: 0 | 1 } } =
  {
    date: {
      name: localized('Date'),
      menu: localized('Date received'),
      dirs: [localized('Newest first'), localized('Oldest first')],
      asc: 1,
    },
    label: {
      name: localized('Label'),
      menu: localized('Label, in sections'),
      dirs: [localized('Subjects A to Z'), localized('Subjects Z to A')],
      asc: 0,
    },
    flag: {
      name: localized('Flag'),
      menu: localized('Flag, in sections'),
      dirs: [localized('Flagged on top'), localized('Flagged at the bottom')],
      asc: 1,
    },
    size: {
      name: localized('Size'),
      menu: localized('Attachment size'),
      dirs: [localized('Largest first'), localized('Smallest first')],
      asc: 1,
    },
    subject: {
      name: localized('Subject'),
      menu: localized('Subject, alphabetical'),
      dirs: [localized('A to Z'), localized('Z to A')],
      asc: 0,
    },
  };

export const inSections = (sort: Sort) => sort.by === 'label' || sort.by === 'flag';

// One key per mailbox; every search shares one.
export function sortKey(perspective: MailboxPerspective) {
  const p = perspective as MailboxPerspective & { searchQuery?: string; kind?: string };
  if (p.searchQuery !== undefined) return 'search';
  return [
    p.constructor.name,
    p.kind || '',
    p
      .categories()
      .map((c) => c.id)
      .sort()
      .join(','),
    [...p.accountIds].sort().join(','),
  ].join('|');
}

export function sortFor(perspective: MailboxPerspective): Sort {
  const saved = (AppEnv.config.get(SORT_KEY) || {})[sortKey(perspective)];
  return saved && SORTS[saved.by] ? saved : DEFAULT;
}

export function setSort(perspective: MailboxPerspective, sort: Sort) {
  AppEnv.config.set(SORT_KEY, {
    ...(AppEnv.config.get(SORT_KEY) || {}),
    [sortKey(perspective)]: sort,
  });
}

// The sections folded shut in a mailbox, by section key.
export function collapsedSections(perspective: MailboxPerspective): string[] {
  return (AppEnv.config.get(COLLAPSED_KEY) || {})[sortKey(perspective)] || [];
}

export function toggleSection(perspective: MailboxPerspective, section: string) {
  const collapsed = collapsedSections(perspective);
  AppEnv.config.set(COLLAPSED_KEY, {
    ...(AppEnv.config.get(COLLAPSED_KEY) || {}),
    [sortKey(perspective)]: collapsed.includes(section)
      ? collapsed.filter((s) => s !== section)
      : [...collapsed, section],
  });
}

class SqlSortOrder extends Attributes.SortOrder {
  expression: string;

  constructor(attr, direction: 'ASC' | 'DESC', expression: string) {
    super(attr, direction);
    this.expression = expression;
  }

  orderBySQL() {
    return `${this.expression} ${this.direction}`;
  }
}

// The attachments of a thread live only in each message's JSON. Its `id` attribute keeps the
// query off ModelQuery's ThreadCategory subselect and never reads as a changed sort value; a
// new message moves the thread through the date tie-break instead.
const sizeExpression =
  "(SELECT IFNULL(SUM(json_extract(f.value, '$.size')), 0) FROM `Message` m, " +
  "json_each(m.data, '$.files') f WHERE m.threadId = `Thread`.`id`)";

// The SQL order for a sort. Sorts in sections group the list's own date order.
export function sortOrders(perspective: MailboxPerspective, { by, dir }: Sort) {
  const dateAttr = perspective.isSent()
    ? Thread.attributes.lastMessageSentTimestamp
    : Thread.attributes.lastMessageReceivedTimestamp;
  const newest = dateAttr.descending();
  // The first direction is "largest first" for size and A to Z for subject.
  const most = dir === 0 ? 'DESC' : 'ASC';
  const aToZ = dir === 0 ? 'ASC' : 'DESC';
  switch (by) {
    case 'size':
      return [new SqlSortOrder(Thread.attributes.id, most, sizeExpression), newest];
    case 'subject':
      return [
        new SqlSortOrder(
          Thread.attributes.subject,
          aToZ,
          'LTRIM(`Thread`.`subject`, char(32, 9, 10, 13)) COLLATE NOCASE'
        ),
        newest,
      ];
    case 'date':
      return [dir === 0 ? newest : dateAttr.ascending()];
    default:
      return [newest];
  }
}

// What the size sort counts, from the messages the list joins in: every file of the thread.
export function attachmentBytes(thread: Thread & { __messages?: { files: { size: number }[] }[] }) {
  return (thread.__messages || []).reduce(
    (sum, m) => sum + (m.files || []).reduce((s, f) => s + (f.size || 0), 0),
    0
  );
}
