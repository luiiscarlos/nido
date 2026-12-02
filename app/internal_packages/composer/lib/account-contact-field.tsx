import React, { CSSProperties } from 'react';
import {
  localized,
  AccountStore,
  ContactStore,
  Account,
  Contact,
  DraftEditingSession,
  Message,
} from 'mailspring-exports';
import { ChevronDown } from 'lucide-react';
import { NidoMenu, InjectedComponentSet } from 'mailspring-component-kit';

interface AccountContactFieldProps {
  accounts: Account[];
  value: Contact;
  session: DraftEditingSession;
  draft: Message;
  onChange: (val: { from: Contact[]; cc: Contact[]; bcc: Contact[] }) => void;
}

export default class AccountContactField extends React.Component<AccountContactFieldProps> {
  static displayName = 'AccountContactField';

  _onChooseContact = async (contact: Contact) => {
    const { draft, session, onChange } = this.props;
    const { autoaddress } = AccountStore.accountForEmail(contact.email);

    const existing = [...draft.to, ...draft.cc, ...draft.bcc].map((c) => c.email);
    let autocontacts = await ContactStore.parseContactsInString(autoaddress.value);
    autocontacts = autocontacts.filter((c) => !existing.includes(c.email));

    onChange({
      from: [contact],
      cc: [...draft.cc].concat(autoaddress.type === 'cc' ? autocontacts : []),
      bcc: [...draft.bcc].concat(autoaddress.type === 'bcc' ? autocontacts : []),
    });
    session.ensureCorrectAccount();
  };

  _renderAccountSelector() {
    if (!this.props.value) {
      return <span />;
    }

    const label = this.props.value.toString();
    const multipleAccounts = this.props.accounts.length > 1;
    const hasAliases = this.props.accounts[0] && this.props.accounts[0].aliases.length > 0;
    const account = AccountStore.accountForEmail(this.props.value.email);
    const dot =
      account && account.color ? (
        <i className="from-account-dot" style={{ background: account.color }} />
      ) : null;

    if (multipleAccounts || hasAliases) {
      return (
        <button
          type="button"
          className="nido-select from-account-select"
          aria-haspopup="menu"
          title={label}
          onClick={this._onOpenAccounts}
        >
          {dot}
          <span>{label}</span>
          <ChevronDown size={12} strokeWidth={1.6} aria-hidden="true" />
        </button>
      );
    }
    return this._renderAccountSpan(label, {});
  }

  _renderAccountSpan = (label: string, style: React.CSSProperties) => {
    style = {
      ...style,
      position: 'relative',
      top: 13,
      left: '0.5em',
    };

    return (
      <span className="from-single-name" style={style}>
        {label}
      </span>
    );
  };

  // Nido: the accounts and aliases to send from, in the app menu (NidoMenu), the current one ticked.
  _onOpenAccounts = () => {
    const current = this.props.value;
    const items = AccountStore.aliasesFor(this.props.accounts) as (Contact & {
      isAlias?: boolean;
    })[];
    NidoMenu.buildFromTemplate(
      items.map((contact) => ({
        label: contact.toString(),
        type: 'radio' as const,
        checked: contact.email === current.email && contact.name === current.name,
        click: () => this._onChooseContact(contact),
      }))
    ).popup();
  };

  _renderFromFieldComponents = () => {
    const { draft, session, accounts } = this.props;
    return (
      <InjectedComponentSet
        deferred
        className="dropdown-component"
        matching={{ role: 'Composer:FromFieldComponents' }}
        exposedProps={{
          draft,
          session,
          accounts,
          draftFromEmail: draft.from[0] ? draft.from[0].email : undefined,
        }}
      />
    );
  };

  render() {
    return (
      <div className="composer-participant-field from-field">
        <div className="composer-field-label">{localized('From')}:</div>
        {this._renderAccountSelector()}
        {this._renderFromFieldComponents()}
      </div>
    );
  }
}
