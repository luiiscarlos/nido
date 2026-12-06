import React from 'react';
import classnames from 'classnames';
import { webUtils } from 'electron';
import { Search, X } from 'lucide-react';
import { Actions, CanvasUtils, Contact, FocusedContentStore, localized } from 'mailspring-exports';
import { BindGlobalCommands, ListensToFluxStore, ScrollRegion } from 'mailspring-component-kit';
import { ContactsPerspective, Store } from './Store';
import { writeContactsToTempVCF, importContactsFromPaths } from './VCFImportExport';
import { ContactListContextMenu } from './ContactListContextMenu';
import { ContactsFilterButton, perspectiveLabel } from './ContactsFilter';
import { FoundInMailEnabledBar } from './FoundInMailEnabledBar';

// shortcut: draws up to LIMIT contacts without virtualization so each letter can head its
// rows; past it the list says so and search still finds everyone. Upgrade to a windowed list
// with variable row heights if address books this big are common.
const LIMIT = 1000;

const displayName = (c: Contact) => c.name.trim() || c.email || localized('No name');

// A, B, C… with accents folded into their letter (Á with A) and Ñ on its own, as Spanish sorts;
// anything that is not a letter goes under #.
export function letterOf(name: string) {
  const first = (name || '').trim().charAt(0).toLocaleUpperCase();
  if (first === 'Ñ') return 'Ñ';
  const base = first.normalize('NFD').charAt(0);
  return /[A-Z]/.test(base) ? base : '#';
}

function sections(contacts: Contact[]) {
  const out: { letter: string; contacts: Contact[] }[] = [];
  for (const contact of contacts) {
    const letter = letterOf(contact.name.trim() || contact.email);
    const last = out[out.length - 1];
    if (last && last.letter === letter) last.contacts.push(contact);
    else out.push({ letter, contacts: [contact] });
  }
  return out;
}

const Highlight = ({ text, search }: { text: string; search: string }) => {
  const at = search ? text.toLowerCase().indexOf(search.toLowerCase()) : -1;
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + search.length)}</mark>
      {text.slice(at + search.length)}
    </>
  );
};

interface ContactListProps {
  contacts: Contact[];
  search: string;
  perspective: ContactsPerspective;
  focusedId: string | null;
}

interface ContactListState {
  draggingFiles: boolean;
  // Selection mode, as in Mail's list: on after Select or while a contact is picked.
  selecting: boolean;
}

class ContactListWithData extends React.Component<ContactListProps, ContactListState> {
  _dragCounter = 0;
  _unlisten: () => void;
  _searchEl = React.createRef<HTMLInputElement>();
  _rowsEl = React.createRef<HTMLDivElement>();

  _picked = 0;

  state = { draggingFiles: false, selecting: false };

  componentDidMount() {
    // The selection lives on the store's data source; its changes do not go through the store.
    // Unpicking the last contact leaves selection mode.
    this._unlisten = Store.listSource().listen(() => {
      const picked = this._selection().count();
      if (picked === 0 && this._picked > 0) this.setState({ selecting: false });
      this._picked = picked;
      this.forceUpdate();
    }, null);
  }

  componentWillUnmount() {
    this._unlisten?.();
  }

  _selection() {
    return Store.listSource().selection;
  }

  _selecting() {
    return this.state.selecting || this._selection().count() > 0;
  }

  _shown() {
    return this.props.contacts.slice(0, LIMIT);
  }

  _open(contact: Contact) {
    this._selection().clear();
    Actions.setFocus({ collection: 'contact', item: contact });
  }

  // Click opens; Ctrl/Cmd-click adds to the selection (with the open contact, as in the mail
  // list) and Shift-click extends it.
  _onClickRow = (event: React.MouseEvent, contact: Contact) => {
    const selection = this._selection();
    if (event.ctrlKey || event.metaKey) {
      const opened = this.props.contacts.find((c) => c.id === this.props.focusedId);
      if (opened && selection.count() === 0) selection.add(opened);
      selection.toggle(contact);
    } else if (event.shiftKey) {
      const opened = this.props.contacts.find((c) => c.id === this.props.focusedId);
      if (opened && selection.count() === 0) selection.add(opened);
      selection.expandTo(contact);
    } else {
      this._open(contact);
    }
  };

  _onContextMenu = (event: React.MouseEvent, contact: Contact) => {
    event.preventDefault();
    const picked = this._selection().items() as Contact[];
    const contacts = picked.some((c) => c.id === contact.id) ? picked : [contact];
    new ContactListContextMenu(contacts).displayMenu();
  };

  _onKeyDown = (event: React.KeyboardEvent) => {
    if (event.target !== event.currentTarget && event.key !== 'Escape') return;
    const shown = this._shown();
    const at = shown.findIndex((c) => c.id === this.props.focusedId);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next =
        shown[Math.max(0, Math.min(shown.length - 1, at + (event.key === 'ArrowDown' ? 1 : -1)))];
      if (!next) return;
      this._open(next);
      this._rowsEl.current
        ?.querySelector(`[data-contact-id="${next.id}"]`)
        ?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Escape') {
      this._selection().clear();
      Actions.setFocus({ collection: 'contact', item: null });
    } else if (event.key === 'a' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      this._selection().set(shown);
    }
  };

  _onDragStart = (event: React.DragEvent, contact: Contact) => {
    const picked = this._selection().items() as Contact[];
    const items = picked.some((c) => c.id === contact.id) ? picked : [contact];
    const data = {
      ids: items.map((c) => c.id),
      accountIds: [...new Set(items.map((t) => t.accountId))],
    };

    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.dropEffect = 'move';

    const canvas = CanvasUtils.canvasForDragging('contacts', data.ids.length);
    event.dataTransfer.setDragImage(canvas, 10, 10);
    event.dataTransfer.setData('mailspring-contacts-data', JSON.stringify(data));
    event.dataTransfer.setData(`mailspring-accounts=${data.accountIds.join(',')}`, '1');

    // Allow the contacts to be dragged to the desktop as a .vcf file.
    try {
      const filePath = writeContactsToTempVCF(items);
      const filename = require('path').basename(filePath);
      // The DownloadURL second segment MUST match the last path component of the URL.
      event.dataTransfer.setData('DownloadURL', `text/vcard:${filename}:file://${filePath}`);
    } catch (err) {
      console.warn('Could not write temp VCF for drag export:', err);
    }
  };

  // --- VCF file drop-into-list handling ---

  _isFileDrag(e: React.DragEvent) {
    return e.dataTransfer.types.includes('Files');
  }

  _onFileDragEnter = (e: React.DragEvent) => {
    if (!this._isFileDrag(e)) return;
    this._dragCounter++;
    if (this._dragCounter === 1) this.setState({ draggingFiles: true });
  };

  _onFileDragLeave = (e: React.DragEvent) => {
    if (!this._isFileDrag(e)) return;
    this._dragCounter--;
    if (this._dragCounter === 0) this.setState({ draggingFiles: false });
  };

  _onFileDragOver = (e: React.DragEvent) => {
    if (!this._isFileDrag(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  _onFileDrop = (e: React.DragEvent) => {
    if (!this._isFileDrag(e)) return;
    e.preventDefault();
    this._dragCounter = 0;
    this.setState({ draggingFiles: false });

    const vcfFiles = Array.from(e.dataTransfer.files).filter((f) => {
      const lower = f.name.toLowerCase();
      return lower.endsWith('.vcf') || lower.endsWith('.vcard');
    });
    if (vcfFiles.length === 0) return;

    const { perspective } = this.props;
    if (!('accountId' in perspective)) {
      require('mailspring-component-kit').showNidoDialog({
        type: 'info',
        title: localized('Select an Account'),
        message: localized(
          'Please select a specific account from the sidebar before importing contacts.'
        ),
        buttons: [localized('OK')],
      });
      return;
    }
    importContactsFromPaths(
      vcfFiles.map((f) => webUtils.getPathForFile(f)),
      perspective.accountId
    );
  };

  _renderHeader() {
    const { contacts, perspective, search } = this.props;
    const selection = this._selection();
    const picked = selection.count();
    const all = contacts.length > 0 && picked === Math.min(contacts.length, LIMIT);

    return (
      <>
        <header className="contacts-list-header">
          <h2>{localized('Contacts')}</h2>
          <span className="contacts-list-header-meta">
            {`${perspectiveLabel(perspective)} · ${localized('%@ contacts', contacts.length)}`}
          </span>
        </header>
        <BindGlobalCommands
          commands={{ 'core:focus-search': () => this._searchEl.current?.focus() }}
        >
          <div className="contacts-search">
            <Search size={15} strokeWidth={1.6} aria-hidden="true" />
            <input
              ref={this._searchEl}
              type="text"
              value={search}
              placeholder={localized('Search contacts')}
              aria-label={localized('Search contacts')}
              onChange={(e) => Store.setSearch(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') Store.setSearch('');
              }}
            />
            {search.length > 0 && (
              <button
                type="button"
                className="contacts-search-clear"
                aria-label={localized('Clear search')}
                title={localized('Clear search')}
                onClick={() => Store.setSearch('')}
              >
                <X size={14} strokeWidth={1.6} aria-hidden="true" />
              </button>
            )}
          </div>
        </BindGlobalCommands>
        <div className={classnames('thread-list-tools', { selecting: this._selecting() })}>
          {this._selecting() ? (
            <>
              <label className="thread-list-tools-select">
                <input
                  type="checkbox"
                  aria-label={localized('Select All')}
                  title={localized('Select All')}
                  disabled={contacts.length === 0}
                  checked={all}
                  ref={(el) => el && (el.indeterminate = picked > 0 && !all)}
                  onChange={() => (all ? selection.clear() : selection.set(this._shown()))}
                />
              </label>
              <button
                type="button"
                className="thread-list-tools-close"
                aria-label={localized('Cancel')}
                title={localized('Cancel')}
                onClick={() => {
                  selection.clear();
                  this.setState({ selecting: false });
                }}
              >
                <X size={14} strokeWidth={1.6} aria-hidden="true" />
              </button>
            </>
          ) : (
            <button
              type="button"
              className="thread-list-tools-text"
              disabled={contacts.length === 0}
              onClick={() => this.setState({ selecting: true })}
            >
              {localized('Select')}
            </button>
          )}
          <ContactsFilterButton selected={perspective} />
        </div>
        <FoundInMailEnabledBar />
      </>
    );
  }

  _renderRows() {
    const { contacts, search, focusedId } = this.props;
    const selectedIds = this._selection().ids();

    if (contacts.length === 0) {
      return (
        <div className="contacts-list-empty">
          {search
            ? localized('No contacts match your search')
            : localized('No contacts to display')}
        </div>
      );
    }
    return (
      <>
        {sections(this._shown()).map(({ letter, contacts }, idx) => (
          <div
            key={`${letter}-${idx}`}
            className="contacts-section"
            role="group"
            aria-label={letter}
          >
            <div className="contacts-section-letter" aria-hidden="true">
              {letter}
            </div>
            {contacts.map((contact) => (
              <div
                key={contact.id}
                data-contact-id={contact.id}
                className={classnames('contact-row', {
                  focused: contact.id === focusedId,
                  selected: selectedIds.includes(contact.id),
                })}
                role="option"
                aria-selected={contact.id === focusedId || selectedIds.includes(contact.id)}
                draggable
                onDragStart={(e) => this._onDragStart(e, contact)}
                onClick={(e) => this._onClickRow(e, contact)}
                onContextMenu={(e) => this._onContextMenu(e, contact)}
              >
                <label
                  className="thread-list-tools-select contact-row-check"
                  onClick={(e) => e.stopPropagation()}
                >
                  <input
                    type="checkbox"
                    aria-label={localized('Select')}
                    tabIndex={this._selecting() ? 0 : -1}
                    checked={selectedIds.includes(contact.id)}
                    onChange={() => {}}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (e.shiftKey) this._selection().expandTo(contact);
                      else this._selection().toggle(contact);
                    }}
                  />
                </label>
                <span className="contact-row-name" dir="auto">
                  <Highlight text={displayName(contact)} search={search} />
                </span>
                <span className="contact-row-detail" dir="auto">
                  {contact.source === 'mail' && !search ? (
                    localized('Found in Mail')
                  ) : (
                    <Highlight text={contact.email} search={search} />
                  )}
                </span>
              </div>
            ))}
          </div>
        ))}
        {contacts.length > LIMIT && (
          <div className="contacts-list-limit">
            {localized('Showing the first %@ contacts. Search to find the rest.', LIMIT)}
          </div>
        )}
      </>
    );
  }

  render() {
    const { draggingFiles } = this.state;
    return (
      <div
        className={classnames('contact-list-drop-target', {
          'dragging-files': draggingFiles,
          selecting: this._selecting(),
        })}
        onDragEnter={this._onFileDragEnter}
        onDragLeave={this._onFileDragLeave}
        onDragOver={this._onFileDragOver}
        onDrop={this._onFileDrop}
      >
        {draggingFiles && (
          <div className="vcf-drop-overlay">
            <div className="vcf-drop-overlay-label">{localized('Drop to Import VCards')}</div>
          </div>
        )}
        {this._renderHeader()}
        <ScrollRegion className="contacts-list">
          <div
            ref={this._rowsEl}
            role="listbox"
            aria-label={localized('Contacts')}
            aria-multiselectable
            tabIndex={0}
            onKeyDown={this._onKeyDown}
          >
            {this._renderRows()}
          </div>
        </ScrollRegion>
      </div>
    );
  }
}

export const ContactList = ListensToFluxStore(ContactListWithData, {
  stores: [Store, FocusedContentStore],
  getStateFromStores: () => ({
    contacts: Store.filteredContacts(),
    search: Store.search(),
    perspective: Store.perspective(),
    focusedId: FocusedContentStore.focusedId('contact'),
  }),
});
ContactList.displayName = 'ContactList';
ContactList.containerStyles = {
  minWidth: 140,
  maxWidth: 450,
};
