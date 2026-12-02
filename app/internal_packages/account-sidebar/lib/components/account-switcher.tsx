import React from 'react';
import { Account, localized, Actions } from 'mailspring-exports';
import { Settings2 } from 'lucide-react';
import { NidoMenu } from 'mailspring-component-kit';
import OnboardingStore from '../../../onboarding/lib/onboarding-store';
import * as AccountCommands from '../account-commands';
import SidebarStore from '../sidebar-store';
import { layoutEntries } from '../sidebar-section';
import { showMailboxLayoutDialog } from './mailbox-layout-dialog';

export default class AccountSwitcher extends React.Component<{
  accounts: Account[];
  sidebarAccountIds: string[];
}> {
  static displayName = 'AccountSwitcher';

  _makeMenuTemplate = () => {
    let template = AccountCommands.menuTemplate(this.props.accounts, this.props.sidebarAccountIds, {
      clickHandlers: true,
    });
    template = template.concat([
      { type: 'separator' },
      { label: `${localized('Add Account')}...`, click: this._onAddAccount },
      { label: `${localized('Manage Accounts')}...`, click: this._onManageAccounts },
      { label: `${localized('Choose & Reorder Mailboxes')}...`, click: this._onChooseMailboxes },
    ]);
    return template;
  };

  // Handlers

  _onAddAccount = () => {
    Actions.switchPreferencesTab('Accounts');
    Actions.openPreferences();
    OnboardingStore.startEmbedded();
  };

  _onManageAccounts = () => {
    Actions.switchPreferencesTab('Accounts');
    Actions.openPreferences();
  };

  _onChooseMailboxes = () => {
    const accounts = this.props.sidebarAccountIds
      .map((id) => this.props.accounts.find((a) => a.id === id))
      .filter(Boolean);
    showMailboxLayoutDialog(
      SidebarStore.mailboxEntries(),
      layoutEntries(accounts).map((e) => e.key)
    );
  };

  _onShowMenu = () => {
    const menu = NidoMenu.buildFromTemplate(this._makeMenuTemplate());
    menu.popup({});
  };

  _onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      this._onShowMenu();
    }
  };

  render() {
    return (
      <button
        className="account-switcher"
        title={localized('Account switcher')}
        aria-label={localized('Account switcher')}
        aria-haspopup="menu"
        onMouseDown={this._onShowMenu}
        onKeyDown={this._onKeyDown}
      >
        <Settings2 size={16} strokeWidth={1.6} aria-hidden="true" />
      </button>
    );
  }
}
