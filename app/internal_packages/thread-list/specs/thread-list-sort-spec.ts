import {
  DatabaseStore,
  Label,
  MailboxPerspective,
  MutableQuerySubscription,
  Thread,
} from 'mailspring-exports';
import { sectionsByLabel } from '../lib/thread-list-by-label';
import { sortOrders } from '../lib/thread-list-sort';

const label = (name: string, role?: string) => new Label({ id: name, path: name, role });
const thread = (id: string, subject: string, labels: Label[]) =>
  new Thread({ id, subject, labels, folders: [] } as any);

describe('thread list sort', function threadListSortSpec() {
  describe('sectionsByLabel', () => {
    // Newest first, as the list hands them over.
    const work = label('Work');
    const bills = label('Bills');
    const threads = [
      thread('1', 'Monday meeting', [work, label('Inbox', 'inbox')]),
      thread('2', 'Power bill', [bills]),
      thread('3', 'Newsletter', []),
      thread('4', 'November rent', [work, bills]),
    ];

    it('orders sections by their newest thread, threads by subject, no label last', () => {
      const sections = sectionsByLabel(threads, 0);
      expect(sections.map((s) => s.name)).toEqual(['Work', 'Bills', 'No label']);
      expect(sections[0].threads.map((t) => t.subject)).toEqual([
        'Monday meeting',
        'November rent',
      ]);
    });

    it('puts a thread with two labels in both and reverses subjects for Z–A', () => {
      const sections = sectionsByLabel(threads, 1);
      expect(sections[1].threads.map((t) => t.id)).toEqual(['2', '4']);
      expect(sections[0].threads.map((t) => t.id)).toEqual(['4', '1']);
    });
  });

  describe('sortOrders', () => {
    const inbox = { isSent: () => false } as MailboxPerspective;

    it('sorts by subject without case, newest first on ties', () => {
      const sql = sortOrders(inbox, { by: 'subject', dir: 1 }).map((o) => o.orderBySQL(Thread));
      expect(sql).toEqual([
        'LTRIM(`Thread`.`subject`, char(32, 9, 10, 13)) COLLATE NOCASE DESC',
        '`Thread`.`lastMessageReceivedTimestamp` DESC',
      ]);
    });

    it('keeps the chosen order when the list asks for another range', () => {
      const subscription = new MutableQuerySubscription<Thread>(
        DatabaseStore.findAll<Thread>(Thread).limit(0)
      );
      subscription.setSortOrders(sortOrders(inbox, { by: 'starred', dir: 0 }));
      subscription.replaceRange({ start: 0, end: 50 });
      expect(subscription.query().sql()).toContain(
        'ORDER BY `Thread`.`starred` DESC, `Thread`.`lastMessageReceivedTimestamp` DESC'
      );
    });
  });
});
