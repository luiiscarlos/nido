import { clipboard } from 'electron';
import {
  Copy,
  Download,
  Mail,
  Pencil,
  Search,
  SquareCheck,
  SquareMinus,
  Trash2,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import { localized, Contact } from 'mailspring-exports';
import { Store } from './Store';
import { exportContactsToFile } from './VCFImportExport';
import { showGPeopleReadonlyNotice } from './GoogleSupport';
import {
  addToGroup,
  composeTo,
  deleteContacts,
  removeFromGroup,
  searchMailFrom,
} from './ContactActions';

type TemplateItem =
  | { label: string; icon?: unknown; click?: () => void; submenu?: TemplateItem[] }
  | { type: 'separator' };

// Nido: the order of the mail list's menu (thread-list-context-menu.ts): Select first, then
// search, write and copy, edit, export and group, and delete last. What does not apply is left
// out instead of disabled. Contacts found in mail can't be edited, exported or deleted.
export class ContactListContextMenu {
  contacts: Contact[];

  constructor(contacts: Contact[]) {
    this.contacts = contacts;
  }

  get own() {
    return this.contacts.filter((c) => c.source !== 'mail');
  }

  selectItem(): TemplateItem {
    const selection = Store.listSource().selection;
    const ids = selection.ids();
    const selected = this.contacts.every((c) => ids.includes(c.id));
    return {
      label: selected ? localized('Deselect') : localized('Select'),
      icon: selected ? SquareMinus : SquareCheck,
      click: () =>
        selected ? selection.remove(this.contacts) : this.contacts.forEach((c) => selection.add(c)),
    };
  }

  searchItem(): TemplateItem | null {
    if (this.contacts.length !== 1) return null;
    const { email } = this.contacts[0];
    if (!email) return null;
    return {
      label: `${localized('Search for')} ${email}`,
      icon: Search,
      click: () => searchMailFrom([email]),
    };
  }

  get withEmail() {
    return this.contacts.filter((c) => c.email);
  }

  writeItem(): TemplateItem | null {
    const to = this.withEmail;
    if (!to.length) return null;
    return {
      label: localized('Write'),
      icon: Mail,
      click: () => composeTo(to),
    };
  }

  copyItem(): TemplateItem | null {
    const to = this.withEmail;
    if (!to.length) return null;
    return {
      label: localized('Copy Email Address'),
      icon: Copy,
      click: () => clipboard.writeText(to.map((c) => c.email).join(', ')),
    };
  }

  editItem(): TemplateItem | null {
    if (this.contacts.length !== 1 || this.own.length !== 1) return null;
    const contact = this.contacts[0];
    return {
      label: localized('Edit'),
      icon: Pencil,
      click: () => {
        if (showGPeopleReadonlyNotice(contact.accountId)) return;
        Store.setEditing(contact.id);
      },
    };
  }

  exportItem(): TemplateItem | null {
    const own = this.own;
    if (!own.length) return null;
    return {
      label:
        own.length === 1
          ? localized('Export vCard...')
          : localized('Export %@ vCards...', String(own.length)),
      icon: Download,
      click: () => exportContactsToFile(own),
    };
  }

  // Groups belong to one account, so this needs every contact from the same one.
  addToGroupItem(): TemplateItem | null {
    const own = this.own;
    const accountId = own[0]?.accountId;
    if (!own.length || own.some((c) => c.accountId !== accountId)) return null;
    const perspective = Store.perspective();
    const current = perspective.type === 'group' ? perspective.groupId : null;
    const groups = Store.groups().filter((g) => g.accountId === accountId && g.id !== current);
    if (!groups.length) return null;
    return {
      label: localized('Add to Group'),
      icon: UserPlus,
      submenu: groups.map((group) => ({ label: group.name, click: () => addToGroup(own, group) })),
    };
  }

  removeFromGroupItem(): TemplateItem | null {
    const own = this.own;
    if (!own.length || Store.perspective().type !== 'group') return null;
    return {
      label: localized('Remove from Group'),
      icon: UserMinus,
      click: () => removeFromGroup(own),
    };
  }

  deleteItem(): TemplateItem | null {
    const own = this.own;
    if (!own.length) return null;
    return {
      label: localized('Delete'),
      icon: Trash2,
      click: () => deleteContacts(own),
    };
  }

  template(): TemplateItem[] {
    const items: (TemplateItem | null)[] = [
      this.selectItem(),
      { type: 'separator' },
      this.searchItem(),
      { type: 'separator' },
      this.writeItem(),
      this.copyItem(),
      { type: 'separator' },
      this.editItem(),
      this.exportItem(),
      this.addToGroupItem(),
      this.removeFromGroupItem(),
      { type: 'separator' },
      this.deleteItem(),
    ];

    // Drop nulls, then leading, trailing and doubled separators.
    const compacted = items.filter(Boolean);
    return compacted.filter((item, idx, arr) => {
      if (!('type' in item)) return true;
      return idx !== 0 && idx !== arr.length - 1 && !('type' in arr[idx - 1]);
    });
  }

  displayMenu() {
    require('mailspring-component-kit').NidoMenu.buildFromTemplate(this.template()).popup();
  }
}
