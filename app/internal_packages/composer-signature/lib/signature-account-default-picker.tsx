import React from 'react';
import { ChevronDown } from 'lucide-react';
import { localized, Actions, IAliasSet, ISignature, IDefaultSignatures } from 'mailspring-exports';
import { NidoMenu } from 'mailspring-component-kit';

interface SignatureAccountDefaultPickerProps {
  defaults: IDefaultSignatures;
  signature: ISignature;
  accountsAndAliases: IAliasSet;
}

// Nido: the accounts and aliases this signature is the default for, ticked in the app menu
// (NidoMenu); the menu stays open so several can be toggled in a row.
export default class SignatureAccountDefaultPicker extends React.Component<SignatureAccountDefaultPickerProps> {
  _onOpen = () => {
    const { accountsAndAliases, defaults, signature } = this.props;
    // The store applies each toggle after the click, so the menu redraws from its own copy.
    const on = new Set(
      accountsAndAliases.filter((a) => defaults[a.email] === signature.id).map((a) => a.email)
    );
    const template = () =>
      accountsAndAliases.map((accountOrAlias) => ({
        label: accountOrAlias.email,
        type: 'checkbox' as const,
        checked: on.has(accountOrAlias.email),
        keepOpen: true,
        click: () => {
          if (on.has(accountOrAlias.email)) on.delete(accountOrAlias.email);
          else on.add(accountOrAlias.email);
          Actions.toggleAccount(accountOrAlias.email);
        },
      }));
    NidoMenu.buildFromTemplate(template()).popup({ refresh: template });
  };

  render() {
    const { accountsAndAliases, defaults, signature } = this.props;
    const count = accountsAndAliases.filter((a) => defaults[a.email] === signature.id).length;
    const noun = count === 1 ? localized('Account') : localized('Accounts');

    return (
      <div className="account-picker">
        {localized('Default for:')}{' '}
        <button type="button" className="nido-select" aria-haspopup="menu" onClick={this._onOpen}>
          <span>{`${count} ${noun}`}</span>
          <ChevronDown size={12} strokeWidth={1.6} aria-hidden="true" />
        </button>
      </div>
    );
  }
}
