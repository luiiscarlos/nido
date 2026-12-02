import React from 'react';
import { UserPlus } from 'lucide-react';
import { Account, AccountStore, Actions, localized } from 'mailspring-exports';
import { Store } from './Store';
import { showGPeopleReadonlyNotice } from './GoogleSupport';

// The accounts a new contact can go to: the filtered account if it keeps contacts, otherwise
// every account that does.
export function newContactAccounts(): Account[] {
  const withBook = AccountStore.accounts().filter((a) =>
    Store.books().some((b) => b.accountId === a.id)
  );
  const perspective = Store.perspective();
  if ('accountId' in perspective) {
    const filtered = withBook.find((a) => a.id === perspective.accountId);
    if (filtered) return [filtered];
  }
  return withBook;
}

export function startNewContact(account: Account) {
  if (showGPeopleReadonlyNotice(account.id)) return;
  Store.listSource().selection.clear();
  Actions.setFocus({ collection: 'contact', item: null });
  Store.setEditing('new', account.id);
}

// Nido: New Contact is the band's accent pill, where Compose sits in Mail. With one account it
// creates there; with several it asks which.
export const NewContactButton = ({ disabled }: { disabled: boolean }) => {
  const accounts = newContactAccounts();
  const onClick = () => {
    if (accounts.length === 1) {
      startNewContact(accounts[0]);
      return;
    }
    require('mailspring-component-kit')
      .NidoMenu.buildFromTemplate([
        { label: localized('New contact in'), heading: true },
        ...accounts.map((account) => ({
          label: account.label,
          click: () => startNewContact(account),
        })),
      ])
      .popup();
  };

  return (
    <button
      type="button"
      className="btn btn-toolbar contacts-new"
      disabled={disabled || accounts.length === 0}
      aria-haspopup={accounts.length > 1 ? 'menu' : undefined}
      title={
        accounts.length ? localized('New Contact') : localized('No account can store contacts')
      }
      onClick={onClick}
    >
      <UserPlus size={16} strokeWidth={1.6} aria-hidden="true" />
      <span className="contacts-new-label">{localized('New Contact')}</span>
    </button>
  );
};
