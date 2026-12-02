import React from 'react';
import { File, FocusedPerspectiveStore, Thread } from 'mailspring-exports';
import { SORT_KEY, attachmentBytes, sortFor } from './thread-list-sort';

const sizeSorted = () => sortFor(FocusedPerspectiveStore.current()).by === 'size';

// Nido: the attachment size beside the time while the list is sorted by size (mockup). Rows
// cache their columns, so the mark follows the sort and the mailbox itself.
export default function SizeMark({ thread }: { thread: Thread }) {
  const [shown, setShown] = React.useState(sizeSorted);
  React.useEffect(() => {
    const update = () => setShown(sizeSorted());
    const sub = AppEnv.config.onDidChange(SORT_KEY, update);
    const unlisten = FocusedPerspectiveStore.listen(update);
    return () => {
      sub.dispose();
      unlisten();
    };
  }, []);
  const bytes = shown ? attachmentBytes(thread) : 0;
  if (!bytes) return null;
  return <span className="thread-sizemark">{File.prototype.displayFileSize(bytes)}</span>;
}
