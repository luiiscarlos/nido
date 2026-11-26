import { Account, AccountStore, MailboxPerspective, Thread } from 'mailspring-exports';

describe('Nido mailboxes (To or CC, Attachments, Today)', function nidoMailboxes() {
  beforeEach(() => {
    const account = new Account({
      id: 'a1',
      emailAddress: 'Me@Example.com',
      aliases: ['Work <work@example.com>', 'me@example.com'],
    });
    spyOn(AccountStore, 'accountForId').andReturn(account);
    spyOn(AccountStore, 'accounts').andReturn([account]);
  });

  it('comes back after a restart', () => {
    ['to-or-cc', 'attachments', 'today'].forEach((kind: 'to-or-cc' | 'attachments' | 'today') => {
      const perspective = MailboxPerspective.forNido(kind, ['a1']);
      const restored = MailboxPerspective.fromJSON(
        JSON.parse(JSON.stringify(perspective.toJSON()))
      );
      expect(restored.isEqual(perspective)).toBe(true);
    });
  });

  it('looks for the main address and every alias, once each', () => {
    const perspective = MailboxPerspective.forNido('to-or-cc', ['a1']) as any;
    expect(perspective._searchQuery()).toBe('to:"me@example.com" OR to:"work@example.com"');
  });

  it('asks SQL again instead of letting a changed thread into a search list', () => {
    const subscription = MailboxPerspective.forNido('attachments', ['a1']).threads() as any;
    spyOn(subscription, 'update');
    subscription._queuedChangeRecords = [
      {
        type: 'persist',
        objectClass: 'Thread',
        objects: [new Thread({ id: 't1', accountId: 'a1' })],
      },
    ];
    subscription._processChangeRecords();
    expect(subscription.update).toHaveBeenCalledWith({ mustRefetchEntireRange: true });
    expect(subscription._queuedChangeRecords).toEqual([]);
  });

  it('treats Today on another day as a different mailbox', () => {
    const today = MailboxPerspective.forNido('today', ['a1']) as any;
    const tomorrow = MailboxPerspective.forNido('today', ['a1']) as any;
    tomorrow.since = new Date(today.since.getTime() + 86400000);
    expect(today.isEqual(tomorrow)).toBe(false);
  });
});
