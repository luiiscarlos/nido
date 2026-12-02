import {
  Actions,
  ChangeContactGroupMembershipTask,
  Contact,
  ContactGroup,
  DestroyContactTask,
  Thread,
  WorkspaceStore,
} from 'mailspring-exports';
import { Store } from './Store';
import { showGPeopleReadonlyNotice } from './GoogleSupport';

// Actions shared by the action band, the context menu and the contact sheet.

export const composeTo = (contacts: Contact[]) =>
  Actions.composeNewDraftToRecipient(contacts.length === 1 ? contacts[0] : contacts);

const searchQueryFor = (emails: string[]) =>
  emails.map((e) => `"${e.replace(/"/g, '')}"`).join(' OR ');

// Leaves Contacts for Mail with the list searching these addresses.
export function searchMailFrom(emails: string[]) {
  Actions.selectRootSheet(WorkspaceStore.Sheet.Threads);
  Actions.searchQuerySubmitted(searchQueryFor(emails));
}

// The thread opens over the search for the contact, so it sits in the list beside it. The
// focus waits a tick: switching to the search perspective clears the focused thread.
export function openThread(thread: Thread, emails: string[]) {
  searchMailFrom(emails);
  setTimeout(() => Actions.setFocus({ collection: 'thread', item: thread }), 0);
}

export function deleteContacts(contacts: Contact[]) {
  if (contacts.some((c) => c.source === 'gpeople' && showGPeopleReadonlyNotice(c.accountId))) {
    return;
  }
  Actions.queueTask(DestroyContactTask.forRemoving({ contacts }));
}

export function addToGroup(contacts: Contact[], group: ContactGroup) {
  if (showGPeopleReadonlyNotice(group.accountId)) return;
  Actions.queueTask(
    ChangeContactGroupMembershipTask.forMoving({ contacts, group, direction: 'add' })
  );
}

export function removeFromGroup(contacts: Contact[]) {
  const perspective = Store.perspective();
  if (perspective.type !== 'group') return;
  if (showGPeopleReadonlyNotice(perspective.accountId)) return;
  const group = Store.groups().find((g) => g.id === perspective.groupId);
  Actions.queueTask(
    ChangeContactGroupMembershipTask.forMoving({ contacts, group, direction: 'remove' })
  );
}
