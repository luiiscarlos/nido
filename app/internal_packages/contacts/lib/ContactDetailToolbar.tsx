import React from 'react';
import { Download, Mail, Pencil, Trash2, UserMinus, X } from 'lucide-react';
import { FocusContainer, BindGlobalCommands } from 'mailspring-component-kit';
import { Contact, localized } from 'mailspring-exports';
import { Store } from './Store';
import { showGPeopleReadonlyNotice } from './GoogleSupport';
import { exportContactsToFile } from './VCFImportExport';
import { composeTo, deleteContacts, removeFromGroup } from './ContactActions';
import { NewContactButton, newContactAccounts, startNewContact } from './AddContactToolbar';

// Nido: the contacts' band, as Mail's (workspace.less, message-list.less): New Contact as the
// accent pill on the left, then the actions as 32px icons centred in the rest of the row. They
// act on the checked contacts or, with none, on the open one. Like the reader's, they never
// disappear: what can't apply stays in place, disabled.
class ContactDetailToolbarWithData extends React.Component<{ focusedId?: string }> {
  _unlisten: () => void;

  componentDidMount() {
    this._unlisten = Store.listen(() => this.forceUpdate());
    const unlistenSelection = Store.listSource().listen(() => this.forceUpdate(), null);
    const unlistenStore = this._unlisten;
    this._unlisten = () => {
      unlistenStore();
      unlistenSelection();
    };
  }

  componentWillUnmount() {
    this._unlisten?.();
  }

  actionSet(): Contact[] {
    const selection = Store.listSource().selection;
    if (selection.count() > 0) return selection.items() as Contact[];
    const focused = Store.filteredContacts().find((c) => c.id === this.props.focusedId);
    return focused ? [focused] : [];
  }

  _onEdit = (contact: Contact) => {
    if (showGPeopleReadonlyNotice(contact.accountId)) return;
    Store.setEditing(contact.id);
  };

  render() {
    const editing = Store.editing() !== false;
    const selection = Store.listSource().selection;
    const picked = selection.count();
    const contacts = editing ? [] : this.actionSet();
    const own = contacts.filter((c) => c.source !== 'mail');
    const editable = contacts.length === 1 && own.length === 1;
    const inGroup = Store.perspective().type === 'group';

    const commands = {};
    const accounts = newContactAccounts();
    if (!editing && accounts.length === 1) {
      commands['core:add-item'] = () => startNewContact(accounts[0]);
    }
    if (own.length) {
      commands['core:delete-item'] = () => deleteContacts(own);
      commands['contacts:export-vcf-selected'] = () => exportContactsToFile(own);
      if (inGroup) commands['core:remove-from-view'] = () => removeFromGroup(own);
    }
    if (editable) commands['core:edit-item'] = () => this._onEdit(own[0]);

    const action = (label: string, Icon: typeof Mail, enabled: boolean, onClick: () => void) => (
      <button
        type="button"
        className="btn btn-toolbar"
        title={label}
        aria-label={label}
        disabled={!enabled}
        onClick={onClick}
      >
        <Icon size={16} strokeWidth={1.6} aria-hidden="true" />
      </button>
    );

    return (
      <BindGlobalCommands key={Object.keys(commands).join(',')} commands={commands}>
        <div className="contacts-band">
          <NewContactButton disabled={editing} />
          <div className="contacts-band-actions">
            {picked > 0 && !editing ? (
              <span className="nido-selection-count">
                {localized('%@ selected', picked)}
                <button
                  type="button"
                  className="btn btn-toolbar"
                  aria-label={localized('Clear selection')}
                  title={localized('Clear selection')}
                  onClick={() => selection.clear()}
                >
                  <X size={14} strokeWidth={1.6} aria-hidden="true" />
                </button>
              </span>
            ) : (
              <span />
            )}
            <div className="contacts-band-group">
              {action(localized('Write'), Mail, contacts.length > 0, () => composeTo(contacts))}
              {action(localized('Edit'), Pencil, editable, () => this._onEdit(own[0]))}
              <span className="contacts-band-separator" />
              {action(localized('Export vCard'), Download, own.length > 0, () =>
                exportContactsToFile(own)
              )}
              {inGroup &&
                action(localized('Remove from Group'), UserMinus, own.length > 0, () =>
                  removeFromGroup(own)
                )}
              <span className="contacts-band-separator" />
              {action(localized('Delete'), Trash2, own.length > 0, () => deleteContacts(own))}
            </div>
            <span />
          </div>
        </div>
      </BindGlobalCommands>
    );
  }
}

export const ContactDetailToolbar = () => (
  <FocusContainer collection="contact">
    <ContactDetailToolbarWithData />
  </FocusContainer>
);
ContactDetailToolbar.displayName = 'ContactDetailToolbar';
