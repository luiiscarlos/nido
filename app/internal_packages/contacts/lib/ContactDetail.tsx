import React from 'react';
import {
  Contact,
  localized,
  Actions,
  SyncbackContactTask,
  AccountStore,
  ContactGroup,
  TaskQueue,
} from 'mailspring-exports';
import { isEqual } from 'underscore';
import { FocusContainer, ListensToFluxStore, ScrollRegion } from 'mailspring-component-kit';
import { parse, ContactBase, ContactInteractorMetadata, apply } from './ContactInfoMapping';
import { ContactDetailRead } from './ContactDetailRead';
import { ContactDetailEdit, ContactEditError, withoutEmptyRows } from './ContactDetailEdit';
import { Store, ContactsPerspective } from './Store';

interface ContactDetailProps {
  editing: string | 'new' | false;
  groups: ContactGroup[];
  contacts: Contact[];
  perspective: ContactsPerspective;
  focusedId?: string;
}

interface ContactDetailState {
  contact: Contact | null;
  data: ContactBase | null;
  metadata: ContactInteractorMetadata | null;
  error?: ContactEditError;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// A contact needs a name or an email address, and every address has to look like one.
function validationError(data: ContactBase): ContactEditError | undefined {
  const emails = (data.emailAddresses || []).map((e) => e.value.trim()).filter(Boolean);
  const name = `${data.name.givenName || ''}${data.name.familyName || ''}`.trim();
  if (!name && !emails.length) {
    return {
      field: 'name',
      message: localized('Add a name or an email address to save the contact.'),
    };
  }
  const bad = emails.find((e) => !EMAIL.test(e));
  if (bad) {
    return {
      field: 'email',
      value: bad,
      message: localized('"%@" is not a valid email address.', bad),
    };
  }
  return undefined;
}

function emptyContactForAccountId(accountId: string) {
  const account = AccountStore.accountForId(accountId);
  const source = account.provider === 'gmail' ? 'gpeople' : 'carddav';
  const info: Contact['info'] =
    source === 'gpeople'
      ? {
          names: [],
          resourceName: '',
          etag: '',
          addresses: [],
        }
      : {
          vcf: `BEGIN:VCARD\r\nVERSION:3.0\r\nUID:${crypto.randomUUID()}\r\nEND:VCARD\r\n`,
          href: '',
        };

  return new Contact({
    source,
    name: '',
    email: '',
    accountId: account.id,
    info,
  });
}

class ContactDetailWithFocus extends React.Component<ContactDetailProps, ContactDetailState> {
  _unlisten: () => void;

  constructor(props: ContactDetailProps) {
    super(props);
    this.state = this.getStateForProps();
  }

  componentDidMount() {
    // Checked contacts replace the sheet with a summary; the selection lives on the data source.
    this._unlisten = Store.listSource().listen(() => this.forceUpdate(), null);
  }

  componentWillUnmount() {
    this._unlisten?.();
  }

  componentDidUpdate(prevProps: ContactDetailProps) {
    const prevContact = prevProps.contacts?.find((c) => c.id === prevProps.focusedId);
    const newContact = this.props.contacts?.find((c) => c.id === this.props.focusedId);

    if (isEqual(prevContact, newContact) && prevProps.editing === this.props.editing) return;
    if (newContact && this.props.editing !== newContact.id) Store.setEditing(false);
    this.setState(this.getStateForProps());
  }

  getStateForProps() {
    const { editing, contacts, focusedId } = this.props;

    const contact =
      editing === 'new' && Store.newAccountId()
        ? emptyContactForAccountId(Store.newAccountId())
        : contacts?.find((c) => c.id === focusedId);

    if (!contact) {
      return { metadata: null, data: null, contact: null, error: undefined };
    }

    const { metadata, data } = parse(contact);

    return {
      contact: contact,
      data,
      metadata,
      error: undefined,
    };
  }

  onCancel = () => {
    Store.setEditing(false);
  };

  onSaveChanges = () => {
    const error = validationError(this.state.data);
    if (error) {
      this.setState({ error });
      return;
    }
    const data = withoutEmptyRows(this.state.data, parse(this.state.contact).data);
    const contact = apply(this.state.contact, data);

    const task = contact.id
      ? SyncbackContactTask.forUpdating({ contact })
      : SyncbackContactTask.forCreating({ contact, accountId: contact.accountId });
    Actions.queueTask(task);
    Store.setEditing(false);

    // A new contact gets its id from the sync engine; open it once it exists.
    if (!contact.id) {
      TaskQueue.waitForPerformLocal(task).then(({ contact: created }) => {
        if (created?.id) Actions.setFocus({ collection: 'contact', item: created });
      });
    }
  };

  _renderSelection(contacts: Contact[]) {
    return (
      <div className="contact-detail-column contact-selection">
        <h3>{localized('%@ contacts', contacts.length)}</h3>
        <p>{contacts.map((c) => (c.name || c.email).split(' ')[0]).join(', ')}</p>
      </div>
    );
  }

  render() {
    const { editing, groups } = this.props;
    const { data, metadata, contact, error } = this.state;
    const picked = Store.listSource().selection.items() as Contact[];

    if (!editing && picked.length > 1) {
      return this._renderSelection(picked);
    }
    if (!data) {
      // As the reader with no thread open (message-list.less .nido-reader-empty).
      return (
        <div className="contact-detail-column">
          <div className="contacts-empty-state">{localized('No contact open')}</div>
        </div>
      );
    }

    return (
      <>
        <ScrollRegion className="contact-detail-column">
          {editing ? (
            <ContactDetailEdit
              data={data}
              contact={contact}
              error={error}
              onChange={(changes) =>
                this.setState({ data: { ...data, ...changes }, error: undefined })
              }
            />
          ) : (
            <ContactDetailRead data={data} contact={contact} metadata={metadata} groups={groups} />
          )}
        </ScrollRegion>
        {editing && (
          <div className="contact-edit-footer">
            <button type="button" className="btn" onClick={this.onCancel}>
              {localized('Cancel')}
            </button>
            <button type="button" className="btn btn-emphasis" onClick={this.onSaveChanges}>
              {editing === 'new' ? localized('Create Contact') : localized('Save Changes')}
            </button>
          </div>
        )}
      </>
    );
  }
}

export const ContactDetail: React.FunctionComponent<ContactDetailProps> = ListensToFluxStore(
  ({ contacts, perspective, editing, groups }) => (
    <FocusContainer collection="contact">
      <ContactDetailWithFocus
        contacts={contacts}
        editing={editing}
        perspective={perspective}
        groups={groups}
      />
    </FocusContainer>
  ),
  {
    stores: [Store],
    getStateFromStores: () => ({
      editing: Store.editing(),
      groups: Store.groups(),
      contacts: Store.filteredContacts(),
      perspective: Store.perspective(),
    }),
  }
);

ContactDetail.displayName = 'ContactDetail';
(ContactDetail as any).containerStyles = {
  minWidth: 360,
  maxWidth: 100000,
};
