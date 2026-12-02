import React, { Component } from 'react';
import { localized, Account } from 'mailspring-exports';
import { EditableList } from 'mailspring-component-kit';
import classnames from 'classnames';

interface PreferencesAccountListProps {
  accounts: Account[];
  selected: Account;
  offlineAccountIds: string[];
  onAddAccount: () => void;
  onReorderAccount: (account: Account, oldIndex: number, newIndex: number) => void;
  onSelectAccount: (account: Account) => void;
  onRemoveAccount: (account: Account) => void;
}

class PreferencesAccountList extends Component<PreferencesAccountListProps> {
  _renderAccountStatus(account: Account) {
    if (account.syncState === Account.SYNC_STATE_AUTH_FAILED) {
      return <div className="account-status error">{localized('Cannot authenticate')}</div>;
    }
    if (account.hasSyncStateError()) {
      return <div className="account-status error">{localized('Sync error')}</div>;
    }
    if (this.props.offlineAccountIds.includes(account.id)) {
      return (
        <div className="account-status offline">
          {localized('Offline')} - {localized('Retrying...')}
        </div>
      );
    }
    return null;
  }

  // Nido: rows like the Contacts list: initials with the account color dot, label, address.
  _renderAccount = (account: Account) => {
    const syncError = account.hasSyncStateError();
    return (
      <div className={classnames({ account: true, 'sync-error': syncError })} key={account.id}>
        <span className="account-avatar" aria-hidden="true">
          {(account.label || account.emailAddress || '?').trim()[0].toUpperCase()}
          {account.color ? <i style={{ background: account.color }} /> : null}
        </span>
        <div className="account-text">
          <div className="account-name" dir="auto">
            {account.label}
          </div>
          <div className="account-subtext" dir="auto">
            {account.emailAddress} · {account.displayProvider()}
          </div>
          {this._renderAccountStatus(account)}
        </div>
      </div>
    );
  };

  render() {
    if (!this.props.accounts) {
      return <div className="account-list" />;
    }
    return (
      <EditableList
        className="account-list"
        items={this.props.accounts}
        itemContent={this._renderAccount}
        selected={this.props.selected}
        onReorderItem={this.props.onReorderAccount}
        onCreateItem={this.props.onAddAccount}
        onSelectItem={this.props.onSelectAccount}
        onDeleteItem={this.props.onRemoveAccount}
      />
    );
  }
}

export default PreferencesAccountList;
