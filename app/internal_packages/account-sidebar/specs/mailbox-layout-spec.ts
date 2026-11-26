import { arrange } from '../lib/mailbox-layout';

describe('mailbox layout', function mailboxLayoutSpec() {
  const available = ['inbox', 'unread', 'trash', 'drafts', 'inbox:a'];

  it('shows the usual mailboxes and every account inbox by default', () => {
    expect(arrange(available, null)).toEqual([
      { key: 'inbox', visible: true },
      { key: 'unread', visible: true },
      { key: 'trash', visible: false },
      { key: 'drafts', visible: true },
      { key: 'inbox:a', visible: true },
    ]);
  });

  it('follows the saved order and visibility', () => {
    const layout = { order: ['trash', 'inbox', 'unread', 'drafts', 'inbox:a'], visible: ['trash'] };
    expect(arrange(available, layout).map((r) => `${r.key}:${r.visible}`)).toEqual([
      'trash:true',
      'inbox:false',
      'unread:false',
      'drafts:false',
      'inbox:a:false',
    ]);
  });

  it('appends mailboxes the user never arranged with their default visibility', () => {
    const layout = { order: ['drafts', 'inbox', 'gone'], visible: ['drafts'] };
    expect(arrange(['inbox', 'drafts', 'inbox:b', 'spam'], layout)).toEqual([
      { key: 'drafts', visible: true },
      { key: 'inbox', visible: false },
      { key: 'inbox:b', visible: true },
      { key: 'spam', visible: false },
    ]);
  });
});
