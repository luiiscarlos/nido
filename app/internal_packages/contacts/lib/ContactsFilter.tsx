import React from 'react';
import { Account, AccountStore, ContactBook, ContactGroup, localized } from 'mailspring-exports';
import { ListensToFluxStore } from 'mailspring-component-kit';
import { ContactsPerspective, Store } from './Store';

// Nido: the source column is a filter above the list (mockup #contactos has no third
// column). It offers the same perspectives: every contact, and per account its address
// book, its groups and the contacts found in mail.
const keyOf = (p: ContactsPerspective) =>
  p.type === 'unified'
    ? 'unified'
    : `${p.type}:${p.accountId}:${p.type === 'group' ? p.groupId : ''}`;

interface ContactsFilterProps {
  accounts: Account[];
  books: ContactBook[];
  groups: ContactGroup[];
  selected: ContactsPerspective;
}

function perspectivesFor(account: Account, books: ContactBook[], groups: ContactGroup[]) {
  const options: ContactsPerspective[] = [];
  if (books.some((b) => b.accountId === account.id)) {
    options.push({ accountId: account.id, type: 'all', label: localized('All Contacts') });
    for (const g of groups.filter((g) => g.accountId === account.id)) {
      options.push({ accountId: account.id, type: 'group', groupId: g.id, label: g.name });
    }
  }
  options.push({
    accountId: account.id,
    type: 'found-in-mail',
    label: `${localized('Found in Mail')} (${account.label})`,
  });
  return options;
}

const ContactsFilterWithData = ({ accounts, books, groups, selected }: ContactsFilterProps) => {
  const byKey = new Map<string, ContactsPerspective>([['unified', { type: 'unified' }]]);
  const sections = accounts.map((account) => {
    const options = perspectivesFor(account, books, groups);
    options.forEach((p) => byKey.set(keyOf(p), p));
    return { account, options };
  });

  return (
    <div className="contacts-filter">
      <select
        aria-label={localized('Show contacts from')}
        value={keyOf(selected)}
        onChange={(e) => Store.setPerspective(byKey.get(e.target.value))}
      >
        <option value="unified">{localized('All Contacts')}</option>
        {sections.map(({ account, options }) => (
          <optgroup key={account.id} label={account.label}>
            {options.map((p) => (
              <option key={keyOf(p)} value={keyOf(p)}>
                {p.type === 'found-in-mail' ? localized('Found in Mail') : 'label' in p && p.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
};

export const ContactsFilter = ListensToFluxStore(ContactsFilterWithData, {
  stores: [AccountStore, Store],
  getStateFromStores: () => ({
    accounts: AccountStore.accounts(),
    books: Store.books(),
    groups: Store.groups(),
    selected: Store.perspective(),
  }),
});
ContactsFilter.displayName = 'ContactsFilter';
