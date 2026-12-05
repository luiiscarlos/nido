import React from 'react';
import { AccountStore, Actions, Account, OnlineStatusStore, localized } from 'mailspring-exports';
import PreferencesAccountList from './preferences-account-list';
import PreferencesAccountDetails from './preferences-account-details';
import AddAccountSheet from './add-account-sheet';
import OnboardingStore from '../../../onboarding/lib/onboarding-store';

interface PreferencesAccountsState {
  accounts: Account[];
  selected: Account;
  offlineAccountIds: string[];
  adding: boolean;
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
      OnboardingStore.listen(this._onOnboardingChanged),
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
      adding: OnboardingStore.embedded(),
    };
  }

  _onAccountsChanged = () => {
    this.setState(this.getStateFromStores(this.state));
  };

  // The flow closes itself once the account is added; open the new account's sheet.
  _onOnboardingChanged = () => {
    const added = OnboardingStore.addedEmail();
    const account = added && AccountStore.accounts().find((a) => a.emailAddress === added);
    this.setState({ adding: OnboardingStore.embedded(), selected: account || this.state.selected });
  };

  // Update account list actions
  _onAddAccount() {
    OnboardingStore.startEmbedded();
  }

  _onReorderAccount(account: Account, oldIdx: number, newIdx: number) {
    Actions.reorderAccount(account.id, newIdx);
  }

  _onSelectAccount = (account: Account) => {
    this.setState({ selected: account });
  };

  async _onRemoveAccount(account: Account) {
    const chosen = await require('mailspring-component-kit').showNidoDialog({
      kind: 'danger',
      defaultId: 1,
      cancelId: 0,
      message: localized('Are you sure?'),
      detail: account.emailAddress,
      buttons: [localized('Cancel'), localized('Remove')],
    });
    if (chosen !== 1) return;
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
              selected={this.state.adding ? null : this.state.selected}
              offlineAccountIds={this.state.offlineAccountIds}
              onAddAccount={this._onAddAccount}
              onReorderAccount={this._onReorderAccount}
              onSelectAccount={this._onSelectAccount}
              onRemoveAccount={this._onRemoveAccount}
            />
          </div>
          {this.state.adding ? (
            <AddAccountSheet canCancel={this.state.accounts.length > 0} />
          ) : (
            this.state.selected && (
              <PreferencesAccountDetails
                account={this.state.selected}
                isOffline={this.state.offlineAccountIds.includes(this.state.selected.id)}
                onAccountUpdated={this._onAccountUpdated}
                onAddAccount={this._onAddAccount}
                onRemoveAccount={this._onRemoveAccount}
              />
            )
          )}
        </div>
      </div>
    );
  }
}

export default PreferencesAccounts;
