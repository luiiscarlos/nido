import React from 'react';
import { Reply } from 'lucide-react';
import { Actions, MessageStore, localized } from 'mailspring-exports';

// Nido: the reader's primary action (mockup): an accent "Reply" pill on the left of the
// reader's toolbar slice. Same action as the R shortcut: reply to the last message.
export default function ReplyToolbarButton() {
  const [thread, setThread] = React.useState(() => MessageStore.thread());
  React.useEffect(() => {
    const unlisten = MessageStore.listen(() => setThread(MessageStore.thread()));
    return () => {
      unlisten();
    };
  }, []);
  if (!thread) return null;

  const onReply = () => {
    const messages = MessageStore.items().filter((m) => !m.draft);
    Actions.composeReply({
      thread,
      message: messages[messages.length - 1],
      type: 'reply',
      behavior: 'prefer-existing',
    });
  };

  return (
    <button type="button" className="btn btn-toolbar nido-reply" onClick={onReply}>
      <Reply size={16} strokeWidth={1.6} aria-hidden="true" />
      {localized('Reply')}
    </button>
  );
}
ReplyToolbarButton.displayName = 'ReplyToolbarButton';
