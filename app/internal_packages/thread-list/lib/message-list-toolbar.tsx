import React from 'react';
import { CSSTransition, TransitionGroup } from 'react-transition-group';
import { X } from 'lucide-react';
import { localized, Rx, FocusedContentStore, Thread } from 'mailspring-exports';
import ThreadListStore from './thread-list-store';
import InjectsToolbarButtons, { ToolbarRole } from './injects-toolbar-buttons';

function getObservable() {
  return Rx.Observable.combineLatest(
    Rx.Observable.fromStore(FocusedContentStore),
    ThreadListStore.selectionObservable(),
    (store, items) => ({
      focusedThread: store.focused('thread'),
      items,
    })
    // Nido: checked rows win over the open thread, so the actions always hit what is checked.
  ).map(({ focusedThread, items }) => (items.length || !focusedThread ? items : [focusedThread]));
}

const MessageListToolbar = ({
  items,
  selection,
  injectedButtons,
}: {
  items: Thread[];
  selection: { count: () => number; clear: () => void };
  injectedButtons?: React.ReactElement;
}) => {
  const shouldRender = items.length > 0;
  const picked = selection.count();

  return (
    <TransitionGroup className="message-toolbar-items" component="div">
      {picked > 0 && (
        <CSSTransition key="picked" classNames="opacity-125ms" timeout={125}>
          <span className="nido-selection-count" aria-live="polite">
            {localized('%@ selected', picked)}
            <button
              type="button"
              className="btn btn-toolbar"
              title={`${localized('Clear Selection')} (Esc)`}
              aria-label={localized('Clear Selection')}
              onClick={() => selection.clear()}
            >
              <X size={14} strokeWidth={1.6} aria-hidden="true" />
            </button>
          </span>
        </CSSTransition>
      )}
      {shouldRender ? (
        <CSSTransition key="buttons" classNames="opacity-125ms" timeout={125}>
          {injectedButtons}
        </CSSTransition>
      ) : undefined}
    </TransitionGroup>
  );
};
MessageListToolbar.displayName = 'MessageListToolbar';

const toolbarProps = {
  getObservable,
  extraRoles: [`MessageList:${ToolbarRole}`],
};

export default InjectsToolbarButtons(MessageListToolbar, toolbarProps);
