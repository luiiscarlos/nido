import React from 'react';
import { CSSTransition, TransitionGroup } from 'react-transition-group';
import { Pin, Printer, X } from 'lucide-react';
import { localized, Rx, FocusedContentStore, Thread } from 'mailspring-exports';
import { RetinaImg } from 'mailspring-component-kit';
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

// Nothing open or checked: the same actions (thread-toolbar-buttons, category-picker,
// thread-sharing, thread-snooze, print), disabled, so the band keeps its shape. The real buttons
// need a thread to render.
const IDLE_GROUPS: [icon: string, label: string, level: string, menu?: boolean][][] = [
  [
    ['toolbar-archive.png', 'Archive', ''],
    ['toolbar-spam.png', 'Spam', '3'],
    ['toolbar-trash.png', 'Delete', ''],
  ],
  [
    ['toolbar-star.png', 'Star', '3'],
    ['toolbar-markasunread.png', 'Unread', '3'],
    ['pin', 'Pin', '3'],
  ],
  [
    ['toolbar-movetofolder.png', 'Move to', '2', true],
    ['toolbar-tag.png', 'Label as', '3', true],
    ['ic-toolbar-native-share.png', 'Share', '3'],
  ],
  [['toolbar-snooze.png', 'Snooze', '2']],
  [['printer', 'Print', '3']],
];

const IdleActions = () => (
  <div className="nido-idle-actions">
    {IDLE_GROUPS.map((group, i) => (
      <div className="button-group" key={i}>
        {group.map(([icon, label, level, menu]) => (
          <button
            key={label}
            type="button"
            disabled
            className={`btn btn-toolbar nido-labeled${level && ` nido-labeled-${level}`}${
              menu ? ' btn-category-picker' : ''
            }`}
            title={localized(label)}
            aria-label={localized(label)}
          >
            {icon === 'pin' ? (
              <Pin size={16} strokeWidth={1.6} aria-hidden="true" />
            ) : icon === 'printer' ? (
              <Printer size={16} strokeWidth={1.6} aria-hidden="true" />
            ) : (
              <RetinaImg name={icon} mode={RetinaImg.Mode.ContentIsMask} aria-hidden="true" />
            )}
            <span className="nido-btn-label">{localized(label)}</span>
            {menu && (
              <RetinaImg
                name="dropdown-chevron.png"
                mode={RetinaImg.Mode.ContentIsMask}
                className="nido-btn-chevron"
                aria-hidden="true"
              />
            )}
          </button>
        ))}
      </div>
    ))}
  </div>
);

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
      ) : (
        <CSSTransition key="idle" classNames="opacity-125ms" timeout={125}>
          <IdleActions />
        </CSSTransition>
      )}
    </TransitionGroup>
  );
};
MessageListToolbar.displayName = 'MessageListToolbar';

const toolbarProps = {
  getObservable,
  extraRoles: [`MessageList:${ToolbarRole}`],
};

export default InjectsToolbarButtons(MessageListToolbar, toolbarProps);
