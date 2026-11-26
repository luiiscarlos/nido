import React from 'react';
import { Pin } from 'lucide-react';
import { localized } from 'mailspring-exports';
import { isPinned, onPinnedChange } from './pinned-threads';

// Nido: pin beside the time of a pinned thread in the list (mockup .pinmark). List rows cache
// their columns, so the mark listens for pin changes itself instead of waiting for the row.
export default function PinMark({ threadId }: { threadId: string }) {
  const [pinned, setPinned] = React.useState(() => isPinned(threadId));
  React.useEffect(() => {
    setPinned(isPinned(threadId));
    const sub = onPinnedChange(() => setPinned(isPinned(threadId)));
    return () => sub.dispose();
  }, [threadId]);
  if (!pinned) return null;
  return (
    <Pin
      className="thread-pinmark"
      size={12}
      strokeWidth={1.6}
      role="img"
      aria-label={localized('Pinned')}
    />
  );
}
