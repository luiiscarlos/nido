import {
  localized,
  Actions,
  TaskQueue,
  Thread,
  Account,
  Category,
  CategoryStore,
  Folder,
  Label,
  SyncbackCategoryTask,
  ChangeFolderTask,
  ChangeLabelsTask,
  FocusedPerspectiveStore,
} from 'mailspring-exports';
import { NidoMenu, nidoIconFor } from 'mailspring-component-kit';
import { FolderPlus, Tag } from 'lucide-react';

// Move to / Apply Label as NidoMenus with a search field; typing a name that doesn't exist
// offers to create it.

const byName = (a: Category, b: Category) => a.displayName.localeCompare(b.displayName);

function createThen(account: Account, name: string, then: (created: Category) => void) {
  const task = SyncbackCategoryTask.forCreating({ name, accountId: account.id });
  TaskQueue.waitForPerformRemote(task).then((finished) => {
    if (!finished.created) {
      // A server error is already reported by SyncbackCategoryTask.onError.
      if (finished.error) return;
      AppEnv.showErrorDialog({ title: 'Error', message: localized(`Could not create folder.`) });
      return;
    }
    then(finished.created);
  });
  Actions.queueTask(task);
}

export function moveToCategory(threads: Thread[], account: Account, category: Category) {
  if (category instanceof Folder) {
    // Move only the copies shown in the current folder, as remove / swipe / drag do
    // (see CategoryMailboxPerspective.tasksForRemovingItems).
    const currentCat = (FocusedPerspectiveStore.current().categories() || []).find(
      (c) => c.accountId === account.id
    );
    Actions.queueTask(
      new ChangeFolderTask({
        source: 'Category Picker: New Category',
        threads,
        folder: category,
        sourceFolderIds: currentCat instanceof Folder ? [currentCat.id] : [],
      })
    );
  } else {
    Actions.queueTask(
      new ChangeLabelsTask({
        source: 'Category Picker: New Category',
        labelsToRemove: [].concat(...threads.map((t) => t.labels)),
        labelsToAdd: [category],
        threads,
      })
    );
  }
  Actions.popSheet();
}

export function moveMenuItems(threads: Thread[], account: Account) {
  const currentCategories = FocusedPerspectiveStore.current().categories() || [];
  const currentIds = currentCategories.map((c) => c.id);
  const viewingAllMail = !currentCategories.find((c) => c.role === 'spam' || c.role === 'trash');
  const hidden = ['drafts', 'sent', 'snoozed', ...(viewingAllMail ? ['all'] : [])];
  const shown = CategoryStore.categories(account)
    .filter((c) => !hidden.includes(c.role) && !currentIds.includes(c.id))
    .sort(byName);
  const item = (c: Category) => ({
    label: c.displayName,
    icon: nidoIconFor(c.role || (c instanceof Folder ? 'folder' : 'tag')),
    click: () => moveToCategory(threads, account, c),
  });
  const standard = shown.filter((c) => c.role && c instanceof Folder);
  const user = shown.filter((c) => !(c.role && c instanceof Folder));
  return [...standard.map(item), { type: 'separator' as const }, ...user.map(item)];
}

export function showMoveMenu(threads: Thread[], account: Account) {
  const usesFolders = CategoryStore.getInboxCategory(account) instanceof Folder;
  NidoMenu.buildFromTemplate(moveMenuItems(threads, account)).popup({
    search: {
      placeholder: localized('Move to...'),
      extra: (name) => [
        {
          label: `${localized('Create')} “${name}”`,
          icon: usesFolders ? FolderPlus : Tag,
          click: () => createThen(account, name, (c) => moveToCategory(threads, account, c)),
        },
      ],
    },
  });
}

export function labelMenuItems(threads: Thread[], account: Account) {
  const labels = CategoryStore.categories(account)
    .filter((c) => c instanceof Label && !c.role)
    .sort(byName);
  return labels.map((label) => {
    const usage = threads.filter((t) => t.categories.find((c) => c.id === label.id)).length;
    const all = usage === threads.length;
    return {
      label: label.displayName,
      icon: Tag,
      type: 'checkbox' as const,
      checked: all,
      mixed: usage > 0 && !all,
      click: () =>
        Actions.queueTask(
          new ChangeLabelsTask({
            source: 'Category Picker: Existing Category',
            threads,
            labelsToRemove: all ? [label] : [],
            labelsToAdd: all ? [] : [label],
          })
        ),
    };
  });
}

export function showLabelMenu(threads: Thread[], account: Account) {
  NidoMenu.buildFromTemplate(labelMenuItems(threads, account)).popup({
    search: {
      placeholder: localized('Label as...'),
      extra: (name) => [
        {
          label: `${localized('Create')} “${name}”`,
          icon: Tag,
          click: () =>
            createThen(account, name, (created) =>
              Actions.queueTask(
                new ChangeLabelsTask({
                  source: 'Category Picker: New Category',
                  threads,
                  labelsToRemove: [],
                  labelsToAdd: [created],
                })
              )
            ),
        },
      ],
    },
  });
}
