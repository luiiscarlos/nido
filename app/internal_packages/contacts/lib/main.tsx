import {
  WorkspaceStore,
  ComponentRegistry,
  Actions,
  AccountStore,
  localized,
} from 'mailspring-exports';
import { ContactDetailToolbar } from './ContactDetailToolbar';
import { ContactList } from './ContactList';
import { ContactDetail } from './ContactDetail';
import { Store } from './Store';
import { exportContactsToFile, importContactsFromFile } from './VCFImportExport';

function adjustMenus() {
  const contactMenu: (typeof AppEnv.menu.template)[0] = {
    id: 'Contact',
    label: localized('Contact'),
    submenu: [
      {
        label: localized('New Contact'),
        command: 'core:add-item',
      },
      { type: 'separator' },
      {
        label: localized('Import vCards...'),
        command: 'contacts:import-vcf',
      },
      {
        label: localized('Export All vCards...'),
        command: 'contacts:export-vcf-all',
      },
      {
        label: localized('Export Selected...'),
        command: 'contacts:export-vcf-selected',
      },
      { type: 'separator' },
      {
        label: localized('Edit Contact'),
        command: 'core:edit-item',
      },
      {
        label: localized('Delete Contact'),
        command: 'core:delete-item',
      },
      { type: 'separator' },
      {
        label: localized('Remove from Group'),
        command: 'core:remove-from-view',
      },
    ],
  };

  const template = AppEnv.menu.template.filter(
    (item) => item.id !== 'Thread' && item.id !== 'View'
  );
  const editIndex = template.findIndex((item) => item.id === 'Edit');
  template.splice(editIndex + 1, 0, contactMenu);

  AppEnv.menu.template = template;
  AppEnv.menu.update();
}

let _commandDisposable: { dispose: () => void } | null = null;

function resolveImportAccountId(): string | null {
  const perspective = Store.perspective();
  if ('accountId' in perspective) {
    return perspective.accountId;
  }
  // Unified view — fall back to the first CardDAV-capable account.
  const account = AccountStore.accounts().find((a) => a.provider !== 'gmail');
  return account ? account.id : null;
}

export function activate() {
  // Nido: contacts is also a view of the main window, so the sheet exists in every mode and
  // only the dedicated contacts window jumps to it and rewrites the menu.
  // Nido: two columns as in the mockup; the source list is a filter above the contacts.
  const columns = ['ContactsList', 'ContactsDetail'];
  WorkspaceStore.defineSheet(
    'Contacts',
    { root: true },
    { list: columns, split: columns, splitVertical: columns }
  );

  if (!AppEnv.isMainWindow()) {
    adjustMenus();
    Actions.selectRootSheet(WorkspaceStore.Sheet.Contacts);
  }

  _commandDisposable = AppEnv.commands.add(document.body, {
    'contacts:import-vcf': () => {
      const accountId = resolveImportAccountId();
      if (accountId) {
        importContactsFromFile(accountId);
      } else {
        require('mailspring-component-kit').showNidoDialog({
          type: 'info',
          title: localized('No Compatible Account'),
          message: localized(
            'VCard import requires at least one CardDAV account. Google accounts must be managed via contacts.google.com.'
          ),
          buttons: [localized('OK')],
        });
      }
    },
    'contacts:export-vcf-all': () => {
      const contacts = Store.filteredContacts() || [];
      exportContactsToFile(contacts);
    },
  });

  // Nido: as Mail's list, the contact list draws its own header (title, search, Select and
  // Filter) and has no toolbar row, so it reaches the top; the band sits over the contact.
  ComponentRegistry.register(ContactList, {
    location: WorkspaceStore.Location.ContactsList,
  });
  ComponentRegistry.register(ContactDetail, {
    location: WorkspaceStore.Location.ContactsDetail,
  });
  ComponentRegistry.register(ContactDetailToolbar, {
    location: WorkspaceStore.Location.ContactsDetail.Toolbar,
  });
}

export function deactivate() {
  ComponentRegistry.unregister(ContactList);
  ComponentRegistry.unregister(ContactDetail);
  ComponentRegistry.unregister(ContactDetailToolbar);
  _commandDisposable?.dispose();
  _commandDisposable = null;
}
