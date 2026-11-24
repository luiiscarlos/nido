import { moveMenuItems, labelMenuItems } from '../lib/category-menus';

import {
  Folder,
  Label,
  Thread,
  Actions,
  CategoryStore,
  FocusedPerspectiveStore,
  MailboxPerspective,
} from 'mailspring-exports';

describe('category menus', function () {
  beforeEach(function () {
    this.account = { id: TEST_ACCOUNT_ID };
    this.inbox = new Folder({
      id: 'id-123',
      role: 'inbox',
      path: 'INBOX',
      accountId: TEST_ACCOUNT_ID,
    });
    this.archive = new Folder({
      id: 'id-456',
      role: 'archive',
      path: 'ArCHIVe',
      accountId: TEST_ACCOUNT_ID,
    });
    this.userFolder = new Folder({ id: 'id-789', path: 'MyCategory', accountId: TEST_ACCOUNT_ID });
    this.labelA = new Label({ id: 'lbl-a', path: 'Alpha', accountId: TEST_ACCOUNT_ID });
    this.labelB = new Label({ id: 'lbl-b', path: 'Beta', accountId: TEST_ACCOUNT_ID });

    spyOn(CategoryStore, 'categories').andReturn([
      this.userFolder,
      this.archive,
      this.inbox,
      this.labelA,
      this.labelB,
    ]);
    // Viewing the inbox: it is left out of the move targets.
    spyOn(FocusedPerspectiveStore, 'current').andCallFake(() =>
      MailboxPerspective.forCategory(this.inbox)
    );
    spyOn(Actions, 'queueTask');
    spyOn(Actions, 'popSheet');
  });

  describe('moveMenuItems', function () {
    it('lists standard folders, a separator, then the rest, without the current folder', function () {
      const thread = new Thread({ id: 't1', accountId: TEST_ACCOUNT_ID, folders: [], labels: [] });
      const items = moveMenuItems([thread], this.account);
      expect(items.map((i: any) => i.label || i.type)).toEqual([
        'Archive',
        'separator',
        'Alpha',
        'Beta',
        'MyCategory',
      ]);
    });

    it('queues a ChangeFolderTask when a folder is picked', function () {
      const thread = new Thread({ id: 't1', accountId: TEST_ACCOUNT_ID, folders: [], labels: [] });
      const items = moveMenuItems([thread], this.account);
      (items[0] as any).click();
      const task = (Actions.queueTask as any).calls[0].args[0];
      expect(task.constructor.name).toBe('ChangeFolderTask');
      expect(task.folder).toBe(this.archive);
      expect(task.threadIds).toEqual(['t1']);
    });
  });

  describe('labelMenuItems', function () {
    it('marks labels on all, some or none of the threads', function () {
      const t1 = new Thread({
        id: 't1',
        accountId: TEST_ACCOUNT_ID,
        categories: [this.labelA, this.labelB],
      });
      const t2 = new Thread({ id: 't2', accountId: TEST_ACCOUNT_ID, categories: [this.labelA] });
      const [alpha, beta] = labelMenuItems([t1, t2], this.account);
      expect([alpha.label, alpha.checked, alpha.mixed]).toEqual(['Alpha', true, false]);
      expect([beta.label, beta.checked, beta.mixed]).toEqual(['Beta', false, true]);
    });

    it('removes a label every thread has and adds one they lack', function () {
      const t1 = new Thread({ id: 't1', accountId: TEST_ACCOUNT_ID, categories: [this.labelA] });
      const [alpha, beta] = labelMenuItems([t1], this.account);
      alpha.click();
      beta.click();
      const [remove, add] = (Actions.queueTask as any).calls.map((c) => c.args[0]);
      expect(remove.labelsToRemove).toEqual([this.labelA]);
      expect(add.labelsToAdd).toEqual([this.labelB]);
    });
  });
});
