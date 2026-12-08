import React, { useLayoutEffect, useRef } from 'react';
import { CSSTransition, TransitionGroup } from 'react-transition-group';
import { Ellipsis, X } from 'lucide-react';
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
// thread-snooze), disabled, so the band keeps its shape. The real buttons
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
  ],
  [
    ['toolbar-movetofolder.png', 'Move to', '2', true],
    ['toolbar-tag.png', 'Label as', '3', true],
  ],
  [['toolbar-snooze.png', 'Snooze', '2']],
];

const IdleActions = ({ sizer = false }: { sizer?: boolean }) => (
  <div
    className={`nido-idle-actions${sizer ? ' nido-toolbar-sizer' : ''}`}
    aria-hidden={sizer || undefined}
  >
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
            <RetinaImg name={icon} mode={RetinaImg.Mode.ContentIsMask} aria-hidden="true" />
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

// Direct actions only, which can leave the band for the More menu: buttons that open a
// popover (Move to, Label as, Share, Snooze) need to stay on screen to anchor it.
const OVERFLOWABLE =
  '.message-toolbar-items > :not(.nido-toolbar-sizer) .nido-labeled-3:not(.btn-category-picker):not(.thread-sharing-button)';

// The menu row shows the same icon as the hidden button (a Lucide svg or a masked image).
const buttonIcon = (button: HTMLElement) => {
  const html = button.querySelector('svg, img')?.outerHTML || '';
  const Icon = ({ className }: { className?: string }) => (
    <span className={className} dangerouslySetInnerHTML={{ __html: html }} />
  );
  return Icon;
};

// When the actions don't fit the band even as icons, the last direct ones go into a menu.
const MoreButton = ({ items }: { items: Thread[] }) => {
  const ref = useRef<HTMLButtonElement>(null);

  const fit = () => {
    const more = ref.current;
    const bar = more?.closest('.item-container');
    if (!bar) return;
    const buttons = [...bar.querySelectorAll<HTMLElement>(OVERFLOWABLE)];
    buttons.forEach((b) => b.classList.remove('nido-overflowed'));
    more.hidden = true;
    const sizer = bar.querySelector<HTMLElement>('.nido-toolbar-sizer');
    if (sizer) sizer.style.display = '';
    if (bar.scrollWidth <= bar.clientWidth) return;
    // A band too narrow for the idle row gives up the steady anchor before any action.
    if (sizer) sizer.style.display = 'none';
    if (bar.scrollWidth <= bar.clientWidth) return;
    more.hidden = false;
    for (const b of buttons.reverse()) {
      if (bar.scrollWidth <= bar.clientWidth) break;
      b.classList.add('nido-overflowed');
    }
  };

  // Runs after every render too: a new thread can swap buttons (Spam / Not Spam).
  useLayoutEffect(fit);
  useLayoutEffect(() => {
    const bar = ref.current?.closest('.item-container');
    if (!bar) return;
    const observer = new ResizeObserver(fit);
    observer.observe(bar);
    return () => observer.disconnect();
  }, [items]);

  const onClick = () => {
    const bar = ref.current.closest('.item-container');
    const hidden = [...bar.querySelectorAll<HTMLButtonElement>('.nido-overflowed')];
    require('mailspring-component-kit')
      .NidoMenu.buildFromTemplate(
        hidden.map((b) => ({
          label: b.title,
          enabled: !b.disabled,
          click: () => b.click(),
          icon: buttonIcon(b),
        }))
      )
      .popup();
  };

  return (
    <button
      ref={ref}
      type="button"
      hidden
      className="btn btn-toolbar nido-more-button"
      title={localized('More')}
      aria-label={localized('More')}
      onClick={onClick}
    >
      <Ellipsis size={16} strokeWidth={1.6} aria-hidden="true" />
    </button>
  );
};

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
    <>
      <TransitionGroup className="message-toolbar-items" component="div">
        {/* The idle row, unseen, holds the cell's width so the actions don't re-centre
            when a folder or thread brings a different set (message-list.less). */}
        <CSSTransition key="sizer" classNames="opacity-125ms" timeout={125}>
          <IdleActions sizer />
        </CSSTransition>
        {picked > 0 && (
          <CSSTransition key="picked" classNames="opacity-125ms" timeout={125}>
            {/* Just the number: the full label didn't fit beside the centred actions. */}
            <span
              className="nido-selection-count"
              aria-live="polite"
              title={localized('%@ selected', picked)}
            >
              <span aria-hidden="true">{picked}</span>
              <span className="sr-only">{localized('%@ selected', picked)}</span>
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
      <MoreButton items={items} />
    </>
  );
};
MessageListToolbar.displayName = 'MessageListToolbar';

const toolbarProps = {
  getObservable,
  extraRoles: [`MessageList:${ToolbarRole}`],
};

export default InjectsToolbarButtons(MessageListToolbar, toolbarProps);
