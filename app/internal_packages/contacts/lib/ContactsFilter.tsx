import React from 'react';
import { ListFilter } from 'lucide-react';
import { Account, AccountStore, ContactBook, ContactGroup, localized } from 'mailspring-exports';
import { ContactsPerspective, Store } from './Store';

// Nido: the source of the list (every contact, and per account its address book, its groups and
// the contacts found in mail) is picked from the funnel under the search field, as the mail
// list's Filter.
const keyOf = (p: ContactsPerspective) =>
  p.type === 'unified'
    ? 'unified'
    : `${p.type}:${p.accountId}:${p.type === 'group' ? p.groupId : ''}`;

function perspectivesFor(account: Account, books: ContactBook[], groups: ContactGroup[]) {
  const options: ContactsPerspective[] = [];
  if (books.some((b) => b.accountId === account.id)) {
    options.push({ accountId: account.id, type: 'all', label: localized('All Contacts') });
    for (const g of groups.filter((g) => g.accountId === account.id)) {
      options.push({ accountId: account.id, type: 'group', groupId: g.id, label: g.name });
    }
  }
  options.push({ accountId: account.id, type: 'found-in-mail', label: localized('Found in Mail') });
  return options;
}

// The perspective's name for the list header: "All Contacts", a group, or "Found in Mail",
// with the account when there is more than one.
export function perspectiveLabel(p: ContactsPerspective) {
  if (p.type === 'unified') return localized('All Contacts');
  const name = p.type === 'found-in-mail' ? localized('Found in Mail') : p.label;
  if (AccountStore.accounts().length < 2) return name;
  const account = AccountStore.accountForId(p.accountId);
  return account ? `${name} (${account.label})` : name;
}

export const ContactsFilterButton = ({ selected }: { selected: ContactsPerspective }) => {
  const onClick = () => {
    const current = keyOf(selected);
    const option = (p: ContactsPerspective, label: string) => ({
      label,
      type: 'checkbox',
      checked: keyOf(p) === current,
      click: () => Store.setPerspective(p),
    });
    const template: object[] = [option({ type: 'unified' }, localized('All Contacts'))];
    for (const account of AccountStore.accounts()) {
      template.push({ type: 'separator' }, { label: account.label, heading: true });
      for (const p of perspectivesFor(account, Store.books(), Store.groups())) {
        template.push(option(p, 'label' in p ? p.label : ''));
      }
    }
    require('mailspring-component-kit').NidoMenu.buildFromTemplate(template).popup();
  };

  return (
    <button
      type="button"
      className="thread-list-tools-filter"
      aria-haspopup="menu"
      aria-label={localized('Filter')}
      title={localized('Filter')}
      onClick={onClick}
    >
      <ListFilter size={14} strokeWidth={1.6} aria-hidden="true" />
      {selected.type !== 'unified' && <span className="thread-list-tools-count">1</span>}
    </button>
  );
};
