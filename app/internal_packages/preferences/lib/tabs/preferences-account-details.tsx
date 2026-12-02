/* eslint global-require: 0 */
import fs from 'fs';
import React, { Component } from 'react';
import { shell, ipcRenderer } from 'electron';
import { DatabaseZap, KeyRound, MailPlus, Plus, Trash2 } from 'lucide-react';
import { EditableList, NidoSelect } from 'mailspring-component-kit';
import {
  localized,
  RegExpUtils,
  KeyManager,
  Account,
  AccountAutoaddress,
} from 'mailspring-exports';

interface AutoaddressControlProps {
  autoaddress: AccountAutoaddress;
  onChange: (obj: AccountAutoaddress) => void;
  onTypeChange: (type: 'cc' | 'bcc') => void;
  onSaveChanges: () => void;
}

class AutoaddressControl extends Component<AutoaddressControlProps> {
  render() {
    const { autoaddress, onChange, onTypeChange, onSaveChanges } = this.props;

    return (
      <div>
        <div className="autoaddress-type">
          {localized('When composing, automatically')}
          <NidoSelect
            label={localized('Automatically CC or BCC recipients')}
            value={autoaddress.type}
            options={[
              { value: 'cc', label: localized('Cc') },
              { value: 'bcc', label: localized('Bcc') },
            ]}
            onChange={(type: 'cc' | 'bcc') => onTypeChange(type)}
          />
        </div>
        <input
          type="text"
          aria-label={localized('Comma-separated email addresses to automatically CC or BCC')}
          value={autoaddress.value}
          onChange={(e) => onChange({ ...autoaddress, value: e.target.value })}
          onBlur={onSaveChanges}
          placeholder={localized('Comma-separated email addresses')}
        />
      </div>
    );
  }
}

const bandAction = (label: string, Icon: typeof Plus, onClick: () => void) => (
  <button
    type="button"
    className="btn btn-toolbar"
    title={label}
    aria-label={label}
    onClick={onClick}
  >
    <Icon size={16} strokeWidth={1.6} aria-hidden="true" />
  </button>
);

class PreferencesAccountDetails extends Component<
  {
    account: Account;
    isOffline: boolean;
    onAccountUpdated: (account: Account, newAccount: Account) => void;
    onAddAccount: () => void;
    onRemoveAccount: (account: Account) => void;
  },
  {
    account: Account;
  }
> {
  constructor(props) {
    super(props);
    this.state = { account: props.account.clone() };
  }

  componentDidUpdate(prevProps: {
    account: Account;
    onAccountUpdated: (account: Account, newAccount: Account) => void;
  }) {
    if (prevProps.account !== this.props.account) {
      this.setState({ account: this.props.account.clone() });
    }
  }

  componentWillUnmount() {
    this._saveChanges();
  }

  // Helpers

  /**
   * @private Will transform any user input into alias format.
   * It will ignore any text after an email, if one is entered.
   * If no email is entered, it will use the account's email.
   * It will treat the text before the email as the name for the alias.
   * If no name is entered, it will use the account's name value.
   * @param {string} str - The string the user entered on the alias input
   * @param {object} [account=this.props.account] - The account object
   */
  _makeAlias(str: string, account = this.props.account) {
    const emailRegex = RegExpUtils.emailRegex();
    const match = emailRegex.exec(str);
    if (!match) {
      return `${str || account.name} <${account.emailAddress}>`;
    }
    const email = match[0];
    let name = str.slice(0, Math.max(0, match.index - 1));
    if (!name) {
      name = account.name || localized('No name provided');
    }
    name = name.trim();
    // TODO Sanitize the name string
    return `${name} <${email}>`;
  }

  _saveChanges = () => {
    this.props.onAccountUpdated(this.props.account, this.state.account);
  };

  _setState = (updates, callback = () => {}) => {
    const account = Object.assign(this.state.account.clone(), updates);
    this.setState({ account }, callback);
  };

  _setStateAndSave = (updates: Partial<Account>) => {
    this._setState(updates, () => {
      this._saveChanges();
    });
  };

  // Handlers
  _onAccountAutoaddressUpdated = (autoaddress: AccountAutoaddress) => {
    this._setState({ autoaddress });
  };

  _onAccountAliasCreated = (newAlias: string) => {
    const coercedAlias = this._makeAlias(newAlias);
    const aliases = this.state.account.aliases.concat([coercedAlias]);
    this._setStateAndSave({ aliases });
  };

  _onAccountAliasUpdated = (newAlias: string, alias: string, idx: number) => {
    const coercedAlias = this._makeAlias(newAlias);
    const aliases = this.state.account.aliases.slice();
    let defaultAlias = this.state.account.defaultAlias;
    if (defaultAlias === alias) {
      defaultAlias = coercedAlias;
    }
    aliases[idx] = coercedAlias;
    this._setStateAndSave({ aliases, defaultAlias });
  };

  _onAccountAliasRemoved = (alias: string, idx: number) => {
    const aliases = this.state.account.aliases.slice();
    let defaultAlias = this.state.account.defaultAlias;
    if (defaultAlias === alias) {
      defaultAlias = null;
    }
    aliases.splice(idx, 1);
    this._setStateAndSave({ aliases, defaultAlias });
  };

  _onDefaultAliasSelected = (value: string) => {
    const defaultAlias = value === 'None' ? null : value;
    this._setStateAndSave({ defaultAlias });
  };

  _onReconnect = async () => {
    ipcRenderer.send('command', 'application:add-account', {
      existingAccountJSON: await KeyManager.insertAccountSecrets(this.state.account),
    });
  };

  _onResetCache = () => {
    AppEnv.mailsyncBridge.resetCacheForAccount(this.state.account);
  };

  _onAddSharedMailbox = () => {
    // Intentionally omits account secrets — the shared mailbox flow runs a fresh
    // OAuth sign-in and only needs the provider to route to the right settings page.
    ipcRenderer.send('command', 'application:add-account', {
      existingAccountJSON: this.state.account.toJSON(),
      o365SharedMailbox: true,
    });
  };

  _onManageContacts = () => {
    ipcRenderer.send('command', 'application:show-contacts', {});
  };

  _onSetColor = (colorChanged: Partial<Account>) => {
    // TODO: Ensure that the account color is updated in all places where it is displayed:
    // - internal_packages/composer/lib/account-contict-field.tsx
    // - internal_packages/contacts/lib/ContactsList.tsx
    // - internal_packages/preferecnes/lib/preferences-account-list.tsx
    // - internal/packages/thread-list/lib/thread-lib-participants.tsx
    // - src/components/outline-view.tsx
    this._setState(colorChanged);
  };

  _onResetColor = () => {
    this.state.account.color = '';
    this._saveChanges();
  };

  _onContactSupport = () => {
    shell.openExternal('https://community.getmailspring.com/c/sync/22');
  };

  _onShowErrorDetails = async () => {
    const { id, syncState, settings, provider } = this.props.account;
    const filepath = require('path').join(
      require('@electron/remote').app.getPath('temp'),
      `error-details-${id}-${Date.now()}.html`
    );

    try {
      const logs = await AppEnv.mailsyncBridge.tailClientLog(id);
      const result = [
        `Mailspring Version: ${AppEnv.getVersion()}`,
        `Platform: ${process.platform}`,
        `Account State: ${syncState}`,
        `Account Provider: ${provider}`,
        `IMAP Server: ${settings.imap_host}`,
        `SMTP Server: ${settings.smtp_host}`,
        `--------------------------------------------`,
        logs,
      ].join('\n');

      fs.writeFileSync(
        filepath,
        `<div style="white-space: pre-wrap; font-family: monospace;">${result}</div>`
      );
    } catch (err) {
      AppEnv.showErrorDialog({ title: 'Error', message: `Could not retrieve sync logs. ${err}` });
      return;
    }
    const { BrowserWindow } = require('@electron/remote');
    const win = new BrowserWindow({
      width: 800,
      height: 600,
      title: `Account ${id} - Recent Logs`,
      webPreferences: {
        javascript: false,
        nodeIntegration: false,
      },
    });
    win.loadURL(`file://${filepath}`);
  };

  // Renderers

  _renderErrorDetail(
    message,
    actions: { text: string; action: () => void }[],
    { offline }: { offline?: boolean } = {}
  ) {
    return (
      <div className={`account-error-detail${offline ? ' offline' : ''}`}>
        <div className="message">{message}</div>
        <div style={{ display: 'flex', flexShrink: 0 }}>
          {actions.map(({ text, action }) => (
            <a className="action" onClick={action} key={text}>
              {text}
            </a>
          ))}
        </div>
      </div>
    );
  }

  _renderSyncErrorDetails() {
    const { account } = this.state;

    switch (account.syncState) {
      case Account.SYNC_STATE_AUTH_FAILED:
        return this._renderErrorDetail(
          localized(
            `Mailspring can no longer authenticate with %@. The password or authentication may have changed.`,
            account.emailAddress
          ),
          [
            { text: localized('Reconnect'), action: this._onReconnect },
            { text: localized('Error Details...'), action: this._onShowErrorDetails },
          ]
        );
      case Account.SYNC_STATE_ERROR:
        return this._renderErrorDetail(
          localized(
            `Mailspring encountered errors syncing this account. Crash reports have been sent to the Mailspring team and we'll work to fix these errors in the next release.`
          ),
          [
            { text: localized('Reconnect'), action: this._onReconnect },
            { text: localized('Error Details...'), action: this._onShowErrorDetails },
          ]
        );
      default:
        if (!this.props.isOffline) {
          return null;
        }
        return this._renderErrorDetail(
          localized(
            `Mailspring can't connect to %@ and will keep retrying. This usually means your computer is offline. If your internet connection is working, your mail provider may be having trouble.`,
            account.settings.imap_host || account.emailAddress
          ),
          [
            {
              text: localized('Try now'),
              action: () => AppEnv.mailsyncBridge.sendSyncMailNow(),
            },
            { text: localized('Error Details...'), action: this._onShowErrorDetails },
          ],
          { offline: true }
        );
    }
  }

  render() {
    const { account } = this.state;
    const aliasPlaceholder = this._makeAlias(`alias@${account.emailAddress.split('@')[1]}`);
    const aliases = account.aliases;
    const defaultAlias = account.defaultAlias || 'None';

    return (
      <div className="account-details">
        {/* Nido: the band of Mail and Contacts: Add Account as the accent pill on the left, the
            account's actions as icons centred in the rest of the row */}
        <div className="account-band">
          <button
            type="button"
            className="btn btn-toolbar account-new"
            onClick={this.props.onAddAccount}
          >
            <Plus size={16} strokeWidth={1.8} aria-hidden="true" />
            {localized('Add Account')}
          </button>
          <div className="account-band-actions">
            {bandAction(
              account.provider === 'gmail'
                ? localized('Re-authenticate...')
                : localized('Update Connection Settings...'),
              KeyRound,
              this._onReconnect
            )}
            {account.provider === 'office365' &&
              bandAction(localized('Add Shared Mailbox...'), MailPlus, this._onAddSharedMailbox)}
            {bandAction(localized('Rebuild Cache...'), DatabaseZap, this._onResetCache)}
            {bandAction(localized('Remove'), Trash2, () =>
              this.props.onRemoveAccount(this.props.account)
            )}
          </div>
        </div>
        <header className="account-hero">
          <span className="account-avatar" aria-hidden="true">
            {(account.label || account.emailAddress || '?').trim()[0].toUpperCase()}
            {account.color ? <i style={{ background: account.color }} /> : null}
          </span>
          <div>
            <h3 dir="auto">{account.label}</h3>
            <p dir="auto">
              {account.emailAddress} · {account.displayProvider()}
            </p>
          </div>
        </header>
        {this._renderSyncErrorDetails()}
        <label htmlFor="account-label">
          <h4>{localized('Account Label')}</h4>
        </label>
        <input
          id="account-label"
          type="text"
          value={account.label}
          onBlur={this._saveChanges}
          onChange={(e) => this._setState({ label: e.target.value })}
        />
        <label htmlFor="account-sender-name">
          <h4>{localized('Sender Name')}</h4>
        </label>
        <input
          id="account-sender-name"
          type="text"
          value={account.name}
          onBlur={this._saveChanges}
          onChange={(e) => this._setState({ name: e.target.value })}
        />
        <h4>{localized('Automatic CC / BCC')}</h4>
        <AutoaddressControl
          autoaddress={account.autoaddress}
          onChange={this._onAccountAutoaddressUpdated}
          onTypeChange={(type) =>
            this._setStateAndSave({ autoaddress: { ...this.state.account.autoaddress, type } })
          }
          onSaveChanges={this._saveChanges}
        />
        <h4>{localized('Aliases')}</h4>
        <div className="platform-note">
          {localized(
            'You may need to configure aliases with your mail provider (Outlook, Gmail) before using them.'
          )}
        </div>
        <EditableList
          showEditIcon
          items={account.aliases}
          createInputProps={{ placeholder: aliasPlaceholder }}
          onItemCreated={this._onAccountAliasCreated}
          onItemEdited={this._onAccountAliasUpdated}
          onDeleteItem={this._onAccountAliasRemoved}
        />
        {aliases.length > 0 ? (
          <div className="default-alias-selector">
            <div>{localized('Default for new messages:')}</div>
            <NidoSelect
              label={localized('Default for new messages:').replace(/:$/, '')}
              value={defaultAlias}
              options={[
                { value: 'None', label: `${account.name} <${account.emailAddress}>` },
                ...aliases.map((alias) => ({ value: alias, label: alias })),
              ]}
              onChange={this._onDefaultAliasSelected}
            />
          </div>
        ) : undefined}
        <label htmlFor="account-color">
          <h4>{localized('Account Color')}</h4>
        </label>
        <div style={{ display: 'flex', alignItems: 'flex-end' }}>
          <input
            id="account-color"
            type="color"
            value={account.color}
            onBlur={this._saveChanges}
            onChange={(e) => this._onSetColor({ color: e.target.value })}
          />
          <button
            type="button"
            className="btn"
            style={{ marginLeft: 6 }}
            onClick={this._onResetColor}
          >
            {localized('Reset Account Color')}
          </button>
        </div>
        <h4>{localized('Account Settings')}</h4>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          <button type="button" className="btn" onClick={this._onManageContacts}>
            {localized('Manage Contacts')}
          </button>
        </div>
      </div>
    );
  }
}

export default PreferencesAccountDetails;
