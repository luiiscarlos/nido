// Nido: which cross-account mailboxes the sidebar shows, and in what order. Kept in the local
// config as { order, visible }. A key the user has never arranged (a new account's inbox, a
// newly available mailbox) keeps its default place and visibility.
export const LAYOUT_KEY = 'nido.sidebar.mailboxes';

export interface MailboxLayout {
  order: string[];
  visible: string[];
}

// The default order of the cross-account mailboxes; account inboxes ("inbox:<accountId>") and
// plugin mailboxes follow it.
export const DEFAULT_ORDER = [
  'inbox',
  'unread',
  'starred',
  'snoozed',
  'sent',
  'trash',
  'important',
  'to-or-cc',
  'attachments',
  'today',
  'archive',
  'drafts',
  'spam',
];
const DEFAULT_VISIBLE = ['inbox', 'unread', 'starred', 'snoozed', 'sent', 'drafts'];

const visibleByDefault = (key: string) => DEFAULT_VISIBLE.includes(key) || key.startsWith('inbox:');

export function savedLayout(): MailboxLayout | null {
  return AppEnv.config.get(LAYOUT_KEY) || null;
}

export function saveLayout(layout: MailboxLayout | null) {
  AppEnv.config.set(LAYOUT_KEY, layout);
}

// Orders `available` keys (given in default order) by the saved layout and marks each visible
// or hidden. Unknown saved keys (a removed account) are ignored.
export function arrange(
  available: string[],
  layout: MailboxLayout | null
): { key: string; visible: boolean }[] {
  if (!layout) {
    return available.map((key) => ({ key, visible: visibleByDefault(key) }));
  }
  const known = layout.order.filter((key) => available.includes(key));
  const fresh = available.filter((key) => !layout.order.includes(key));
  return [...known, ...fresh].map((key) => ({
    key,
    visible: layout.order.includes(key) ? layout.visible.includes(key) : visibleByDefault(key),
  }));
}
