import React from 'react';
import { ipcRenderer } from 'electron';
import { AccountStore, Actions, Account, OnlineStatusStore, localized } from 'mailspring-exports';
import PreferencesAccountList from './preferences-account-list';
import PreferencesAccountDetails from './preferences-account-details';

interface PreferencesAccountsState {
  accounts: Account[];
  selected: Account;
  offlineAccountIds: string[];
}

class PreferencesAccounts extends React.Component<
  Record<string, unknown>,
  PreferencesAccountsState
> {
  static displayName = 'PreferencesAccounts';

  unsubscribers: (() => void)[] = [];

  constructor(props) {
    super(props);
    this.state = this.getStateFromStores();
  }

  componentDidMount() {
    this.unsubscribers = [
      AccountStore.listen(this._onAccountsChanged),
      OnlineStatusStore.listen(this._onAccountsChanged),
    ];
  }

  componentWillUnmount() {
    this.unsubscribers.forEach((unsubscribe) => unsubscribe());
  }

  getStateFromStores({ selected }: { selected?: Account } = {}) {
    const accounts = AccountStore.accounts();
    let selectedAccount;
    if (selected) {
      selectedAccount = accounts.find((a) => a.id === selected.id);
    }
    // If selected was null or no longer exists in the AccountStore,
    // just use the first account.
    if (!selectedAccount) {
      selectedAccount = accounts[0];
    }
    return {
      accounts,
      selected: selectedAccount,
      offlineAccountIds: OnlineStatusStore.offlineAccountIds(),
    };
  }

  _onAccountsChanged = () => {
    this.setState(this.getStateFromStores(this.state));
  };

  // Update account list actions
  _onAddAccount() {
    ipcRenderer.send('command', 'application:add-account');
  }

  _onReorderAccount(account: Account, oldIdx: number, newIdx: number) {
    Actions.reorderAccount(account.id, newIdx);
  }

  _onSelectAccount = (account: Account) => {
    this.setState({ selected: account });
  };

  _onRemoveAccount(account: Account) {
    Actions.removeAccount(account.id);
  }

  // Update account actions
  _onAccountUpdated(account: Account, updates: Partial<Account>) {
    Actions.updateAccount(account.id, updates);
  }

  render() {
    return (
      <div className="container-accounts">
        <div className="accounts-content">
          {/* Nido: as Contacts, the list column reaches the top and carries the page title */}
          <div className="preferences-list-column">
            <header className="preferences-page-header">
              <h2>{localized('Accounts')}</h2>
              <span className="meta">
                {localized('Preferences')} · {localized('Mail')}
              </span>
            </header>
            <PreferencesAccountList
              accounts={this.state.accounts}
              selected={this.state.selected}
              offlineAccountIds={this.state.offlineAccountIds}
              onAddAccount={this._onAddAccount}
              onReorderAccount={this._onReorderAccount}
              onSelectAccount={this._onSelectAccount}
              onRemoveAccount={this._onRemoveAccount}
            />
          </div>
          {this.state.selected && (
            <PreferencesAccountDetails
              account={this.state.selected}
              isOffline={this.state.offlineAccountIds.includes(this.state.selected.id)}
              onAccountUpdated={this._onAccountUpdated}
              onAddAccount={this._onAddAccount}
              onRemoveAccount={this._onRemoveAccount}
            />
          )}
        </div>
      </div>
    );
  }
}

export default PreferencesAccounts;
