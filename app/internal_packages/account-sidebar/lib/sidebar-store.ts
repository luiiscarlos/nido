import _ from 'underscore';
import MailspringStore from 'mailspring-store';
import {
  Actions,
  Account,
  AccountStore,
  ThreadCountsStore,
  WorkspaceStore,
  OutboxStore,
  FocusedPerspectiveStore,
  CategoryStore,
  TaskQueue,
  MailboxPerspective,
} from 'mailspring-exports';

import SidebarSection, { accountMailboxes, layoutEntries } from './sidebar-section';
import { LAYOUT_KEY, arrange, savedLayout } from './mailbox-layout';
import * as SidebarActions from './sidebar-actions';
import * as AccountCommands from './account-commands';
import { Disposable } from 'event-kit';
import { ISidebarSection } from './types';

const Sections = {
  Standard: 'Standard',
  User: 'User',
};

class SidebarStore extends MailspringStore {
  _sections: {
    Standard: ISidebarSection;
    User: ISidebarSection[];
  } = {
    Standard: { title: '', items: [] },
    User: [],
  };
  configSubscription: Disposable;
  layoutSubscription: Disposable;

  constructor() {
    super();

    if (AppEnv.savedState.sidebarKeysCollapsed == null) {
      AppEnv.savedState.sidebarKeysCollapsed = {};
    }
    this._registerCommands();
    this._registerMenuItems();
    this._registerListeners();
    this._updateSections();
    this._scheduleMidnight();
  }

  accounts() {
    return AccountStore.accounts();
  }

  sidebarAccountIds() {
    return FocusedPerspectiveStore.sidebarAccountIds();
  }

  standardSection() {
    return this._sections.Standard;
  }

  userSections() {
    return this._sections.User;
  }

  // Every arrangeable mailbox, shown or hidden, in the user's order (for the dialog).
  mailboxEntries() {
    const entries = layoutEntries(this._sidebarAccounts());
    return arrange(
      entries.map((e) => e.key),
      savedLayout()
    ).map(({ key, visible }) => ({ key, visible, item: entries.find((e) => e.key === key).item }));
  }

  _sidebarAccounts() {
    return FocusedPerspectiveStore.sidebarAccountIds()
      .map((id) => AccountStore.accountForId(id))
      .filter((a) => !!a);
  }

  _registerListeners() {
    this.listenTo(Actions.setCollapsedSidebarItem, this._onSetCollapsedByName);
    this.listenTo(SidebarActions.setKeyCollapsed, this._onSetCollapsedByKey);
    this.listenTo(AccountStore, this._onAccountsChanged);
    this.listenTo(FocusedPerspectiveStore, this._onFocusedPerspectiveChanged);
    this.listenTo(WorkspaceStore, this._updateSections);
    this.listenTo(OutboxStore, this._updateSections);
    this.listenTo(ThreadCountsStore, this._updateSections);
    this.listenTo(CategoryStore, this._updateSections);
    this.listenTo(TaskQueue, this._updateSections);

    this.configSubscription = AppEnv.config.onDidChange(
      'core.workspace.showUnreadForAllCategories',
      this._updateSections
    );
    this.layoutSubscription = AppEnv.config.onDidChange(LAYOUT_KEY, this._updateSections);
  }

  // Nido: "Today" starts a new day at midnight. The open Today list is refocused on the new day
  // and the sidebar rebuilt so its item matches.
  _scheduleMidnight = () => {
    const next = new Date();
    next.setHours(24, 0, 1, 0);
    setTimeout(() => {
      const current = FocusedPerspectiveStore.current() as MailboxPerspective & { kind?: string };
      if (current.kind === 'today') {
        Actions.focusMailboxPerspective(MailboxPerspective.forNido('today', current.accountIds));
      }
      this._updateSections();
      this._scheduleMidnight();
    }, next.getTime() - Date.now());
  };

  _onSetCollapsedByKey = (itemKey: string, collapsed: boolean) => {
    const currentValue = AppEnv.savedState.sidebarKeysCollapsed[itemKey];
    if (currentValue !== collapsed) {
      AppEnv.savedState.sidebarKeysCollapsed[itemKey] = collapsed;
      this._updateSections();
    }
  };

  _onSetCollapsedByName = (itemName: string, collapsed: boolean) => {
    let item = this.standardSection().items.find((i) => i.name === itemName);
    if (!item) {
      for (const section of this.userSections()) {
        item = section.items.find((x) => x.name === itemName);
        if (item) {
          break;
        }
      }
    }
    if (!item) {
      return;
    }
    this._onSetCollapsedByKey(item.id, collapsed);
  };

  _registerCommands = (accounts: Account[] = null) => {
    if (accounts == null) {
      accounts = AccountStore.accounts();
    }
    AccountCommands.registerCommands(accounts);
  };

  _registerMenuItems = (accounts: Account[] = null) => {
    if (accounts == null) {
      accounts = AccountStore.accounts();
    }
    AccountCommands.registerMenuItems(accounts, FocusedPerspectiveStore.sidebarAccountIds());
  };

  // TODO Refactor this
  // Listen to changes on the account store only for when the account label
  // or order changes. When accounts or added or removed, those changes will
  // come in through the FocusedPerspectiveStore
  _onAccountsChanged = () => {
    this._updateSections();
  };

  // TODO Refactor this
  // The FocusedPerspectiveStore tells this store the accounts that should be
  // displayed in the sidebar (i.e. unified inbox vs single account) and will
  // trigger whenever an account is added or removed, as well as when a
  // perspective is focused.
  // However, when udpating the SidebarSections, we also depend on the actual
  // accounts in the AccountStore. The problem is that the FocusedPerspectiveStore
  // triggers before the AccountStore is actually updated, so we need to wait for
  // the AccountStore to get updated (via `defer`) before updateing our sidebar
  // sections
  _onFocusedPerspectiveChanged = () => {
    _.defer(() => {
      this._registerCommands();
      this._registerMenuItems();
      this._updateSections();
    });
  };

  _updateSections = () => {
    const accounts = this._sidebarAccounts();
    if (accounts.length === 0) {
      return;
    }

    this._sections[Sections.Standard] = SidebarSection.standardSectionForAccounts(accounts);
    // Nido: one account shows its mailboxes on top (standard section) and its labels or
    // folders under a fixed title. Several fold open each under its address with its own
    // mailboxes, then its labels and folders.
    if (accounts.length === 1) {
      this._sections[Sections.User] = [SidebarSection.forUserCategories(accounts[0])];
      this.trigger();
      return;
    }
    this._sections[Sections.User] = accounts.map((acc) => {
      const section = SidebarSection.forUserCategories(acc, {
        title: acc.label,
        collapsible: true,
      });
      return { ...section, items: [...accountMailboxes(acc), ...section.items] };
    });
    this.trigger();
  };
}

export default new SidebarStore();
