/*
 * decaffeinate suggestions:
 * DS102: Remove unnecessary code created because of implicit returns
 * DS207: Consider shorter variations of null checks
 * Full docs: https://github.com/decaffeinate/decaffeinate/blob/master/docs/suggestions.md
 */
import _ from 'underscore';
import {
  Account,
  CategoryStore,
  Label,
  ExtensionRegistry,
  RegExpUtils,
  MailboxPerspective,
  localized,
} from 'mailspring-exports';

import SidebarItem, { createCategory } from './sidebar-item';
import * as SidebarActions from './sidebar-actions';
import { ISidebarSection, ISidebarItem } from './types';
import { DEFAULT_ORDER, arrange, savedLayout } from './mailbox-layout';

function isSectionCollapsed(title: string) {
  if (AppEnv.savedState.sidebarKeysCollapsed[title] !== undefined) {
    return AppEnv.savedState.sidebarKeysCollapsed[title];
  } else {
    return false;
  }
}

function toggleSectionCollapsed(section: ISidebarSection) {
  if (!section) {
    return;
  }
  SidebarActions.setKeyCollapsed(section.title, !isSectionCollapsed(section.title));
}

// Nido: the cross-account mailboxes, flat (none expands), each with the key the user's layout
// uses (mailbox-layout.ts), in default order. Mailboxes no account has (Important outside
// Gmail) are left out; with a single account its inbox is not repeated.
export function unifiedEntries(accounts: Account[]): { key: string; item: ISidebarItem }[] {
  const accountIds = accounts.map((a) => a.id);
  const all = accounts.length > 1;
  const entries: { key: string; item: ISidebarItem }[] = [];
  const add = (key: string, item: ISidebarItem | null) => item && entries.push({ key, item });
  const byRoles = (name: string, ...roles: string[]) => {
    const categories = CategoryStore.getCategoriesWithRoles(accounts, ...roles);
    if (categories.length === 0) return null;
    // With one account the mailbox keeps its own name; an explicit `name: undefined` would
    // overwrite it (forPerspective merges opts with Object.assign).
    return SidebarItem.forCategories(categories, {
      ...(all && { name }),
      editable: false,
      deletable: false,
    });
  };

  add('inbox', byRoles(localized('All Inboxes'), 'inbox'));
  add('unread', SidebarItem.forUnread(accountIds));
  add('starred', SidebarItem.forStarred(accountIds));
  add('sent', byRoles(localized('All Sent'), 'sent'));
  add('trash', byRoles(localized('All Trash'), 'trash'));
  add('important', byRoles(localized('Important'), 'important'));
  (['to-or-cc', 'attachments', 'today'] as const).forEach((kind) =>
    add(
      kind,
      SidebarItem.forPerspective(`nido-${kind}`, MailboxPerspective.forNido(kind, accountIds))
    )
  );
  add('archive', byRoles(localized('All Archive'), 'archive', 'all'));
  add('drafts', SidebarItem.forDrafts(accountIds, all ? { name: localized('All Drafts') } : {}));
  add('spam', byRoles(localized('All Junk'), 'spam'));

  ExtensionRegistry.AccountSidebar.extensions()
    .filter((ext) => ext.sidebarItem != null)
    .forEach((ext) => {
      const { id, name, iconName, perspective } = ext.sidebarItem(accountIds);
      add(id.toLowerCase(), SidebarItem.forPerspective(id, perspective, { name, iconName }));
    });

  if (all) {
    accounts.forEach((acc) => {
      const cat = CategoryStore.getCategoryByRole(acc, 'inbox');
      if (cat) {
        add(
          `inbox:${acc.id}`,
          SidebarItem.forCategories([cat], { name: acc.label, editable: false, deletable: false })
        );
      }
    });
  }

  // Account inboxes go after the built-in mailboxes, plugin mailboxes last.
  const rank = (key: string) => {
    const at = DEFAULT_ORDER.indexOf(key);
    return at !== -1 ? at : DEFAULT_ORDER.length + (key.startsWith('inbox:') ? 0 : 1);
  };
  return _.sortBy(entries, (e) => rank(e.key));
}

// The mailboxes the user arranges with the layout dialog. With one account its own mailboxes
// (accountMailboxes) always show, so they are left out.
const ACCOUNT_MAILBOX_KEYS = ['inbox', 'drafts', 'sent', 'spam', 'trash', 'archive'];
export function layoutEntries(accounts: Account[]) {
  const entries = unifiedEntries(accounts);
  return accounts.length > 1
    ? entries
    : entries.filter((e) => !ACCOUNT_MAILBOX_KEYS.includes(e.key));
}

// Nido: an account's own mailboxes, shown above its labels and folders.
export function accountMailboxes(account: Account): ISidebarItem[] {
  const byRole = (...roles: string[]) => {
    const cat = roles.map((r) => CategoryStore.getCategoryByRole(account, r)).find(Boolean);
    return cat ? SidebarItem.forCategories([cat], { editable: false, deletable: false }) : null;
  };
  return [
    byRole('inbox'),
    SidebarItem.forPerspective(`Drafts-${account.id}`, MailboxPerspective.forDrafts([account.id])),
    byRole('sent'),
    byRole('spam'),
    byRole('trash'),
    byRole('all', 'archive'),
  ].filter(Boolean);
}

class SidebarSection {
  static empty(title: string): ISidebarSection {
    return {
      title,
      items: [],
    };
  }

  static standardSectionForAccounts(accounts?: Account[]): ISidebarSection {
    const title = localized('All Accounts');
    if (!accounts || accounts.length === 0 || CategoryStore.categories().length === 0) {
      return this.empty(title);
    }
    const entries = layoutEntries(accounts);
    const items = arrange(
      entries.map((e) => e.key),
      savedLayout()
    )
      .filter((e) => e.visible)
      .map((e) => entries.find((x) => x.key === e.key).item);
    // With one account its own mailboxes always show, first; the layout adds the rest.
    return {
      title,
      items: accounts.length === 1 ? [...accountMailboxes(accounts[0]), ...items] : items,
    };
  }

  static forUserCategories(
    account: Account,
    { title, collapsible }: { title?: string; collapsible?: boolean } = {}
  ): ISidebarSection {
    let onCollapseToggled;
    if (!account) {
      return;
    }
    // Compute hierarchy for user categories using known "path" separators
    // NOTE: This code uses the fact that userCategoryItems is a sorted set, eg:
    //
    // Inbox
    // Inbox.FolderA
    // Inbox.FolderA.FolderB
    // Inbox.FolderB
    //
    const items: ISidebarItem[] = [];
    const seenItems: { [key: string]: ISidebarItem } = {};
    for (const category of CategoryStore.userCategories(account)) {
      // https://regex101.com/r/jK8cC2/1
      let item: ISidebarItem = null;
      const re = RegExpUtils.subcategorySplitRegex();
      const itemKey = category.displayName.replace(re, '/');

      let parent = null;
      let parentKey: string = null;
      const parentComponents = itemKey.split('/');
      for (let i = parentComponents.length; i >= 1; i--) {
        parentKey = parentComponents.slice(0, i).join('/');
        parent = seenItems[parentKey];
        if (parent) {
          break;
        }
      }

      if (parent) {
        const itemDisplayName = category.displayName.substr(parentKey.length + 1);
        item = SidebarItem.forCategories([category], { name: itemDisplayName });
        parent.children.push(item);
      } else {
        item = SidebarItem.forCategories([category]);
        items.push(item);
      }
      seenItems[itemKey] = item;
    }

    const inbox = CategoryStore.getInboxCategory(account);
    let iconName = null;

    if (inbox && inbox.constructor === Label) {
      if (title == null) {
        title = localized('Labels');
      }
      iconName = 'tag.png';
    } else {
      if (title == null) {
        title = localized('Folders');
      }
      iconName = 'folder.png';
    }
    const collapsed = isSectionCollapsed(title);
    if (collapsible) {
      onCollapseToggled = toggleSectionCollapsed;
    }
    const titleColor = account.color;

    return {
      title,
      iconName,
      items,
      collapsed,
      titleColor,
      onCollapseToggled,
      onItemCreated(displayName: string) {
        createCategory(account.id, displayName);
      },
    };
  }
}

export default SidebarSection;
