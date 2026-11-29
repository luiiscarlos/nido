import React from 'react';
import { Printer } from 'lucide-react';
import { localized, Actions, FocusedContentStore, Thread } from 'mailspring-exports';

// Prints the reader's markup, so it only applies to the thread that is open there.
const PrintButton = ({ items }: { items: Thread[] }) => {
  const open = FocusedContentStore.focused('thread');
  const title =
    items.length > 1
      ? localized('Only for one thread')
      : items[0]?.id !== open?.id
        ? localized('Open the thread to print it')
        : localized('Print');

  const onClick = () => {
    // Same markup as the reader's Print menu item (message-controls.tsx).
    const root = document.getElementById('message-list')?.parentElement;
    if (root) Actions.printThread(open, root.innerHTML);
  };

  return (
    <div className="button-group nido-print-group">
      <button
        tabIndex={-1}
        disabled={title !== localized('Print')}
        className="btn btn-toolbar nido-labeled nido-labeled-3"
        title={title}
        aria-label={title}
        onClick={onClick}
      >
        <Printer size={16} strokeWidth={1.6} aria-hidden="true" />
        <span className="nido-btn-label">{localized('Print')}</span>
      </button>
    </div>
  );
};
PrintButton.displayName = 'PrintButton';
PrintButton.containerRequired = false;

export default PrintButton;
