import React from 'react';
import ReactDOM from 'react-dom';
import { GripVertical } from 'lucide-react';
import { AccountStore, localized } from 'mailspring-exports';
import { RetinaImg } from 'mailspring-component-kit';
import { ISidebarItem } from '../types';
import { MailboxLayout, arrange, saveLayout, savedLayout } from '../mailbox-layout';

interface Row {
  key: string;
  visible: boolean;
}
interface Props {
  rows: Row[];
  defaults: Row[];
  items: { [key: string]: ISidebarItem };
  onDone: (layout?: MailboxLayout) => void;
}

const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function moveTo(rows: Row[], key: string, index: number) {
  const row = rows.find((r) => r.key === key);
  const rest = rows.filter((r) => r.key !== key);
  return [...rest.slice(0, index), row, ...rest.slice(index)];
}

// Nido: blocking dialog to pick which cross-account mailboxes the sidebar shows and to order
// them by dragging (or with the arrow keys on the grip). Same shell as nido-dialog.tsx.
function MailboxLayoutDialog({ rows: initial, defaults, items, onDone }: Props) {
  const [rows, setRows] = React.useState(initial);
  const [announce, setAnnounce] = React.useState('');
  const [dragKey, setDragKey] = React.useState<string | null>(null);
  const listRef = React.useRef<HTMLUListElement>(null);
  const tops = React.useRef<{ [key: string]: number }>({});
  const drag = React.useRef<{ key: string; y0: number; top0: number; y: number } | null>(null);
  const refocus = React.useRef<string | null>(null);
  const previous = React.useRef(document.activeElement as HTMLElement | null);

  const visibleCount = rows.filter((r) => r.visible).length;
  const nameOf = (key: string) => items[key].name;

  const rowEl = (key: string) =>
    listRef.current.querySelector(`li[data-key="${CSS.escape(key)}"]`) as HTMLElement;

  const followPointer = () => {
    const d = drag.current;
    if (!d) return;
    const li = rowEl(d.key);
    li.style.transform = `translateY(${d.y - d.y0 - (li.offsetTop - d.top0)}px)`;
  };

  // FLIP: rows that changed place slide from where they were.
  React.useLayoutEffect(() => {
    const els = Array.from(listRef.current.children) as HTMLElement[];
    els.forEach((li) => {
      const key = li.dataset.key;
      const delta = (tops.current[key] ?? li.offsetTop) - li.offsetTop;
      if (delta && key !== drag.current?.key && !reduceMotion()) {
        li.animate([{ transform: `translateY(${delta}px)` }, { transform: 'none' }], {
          duration: 200,
          easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
        });
      }
      tops.current[key] = li.offsetTop;
    });
    followPointer();
    if (refocus.current) {
      (rowEl(refocus.current).querySelector('.grip') as HTMLElement).focus();
      refocus.current = null;
    }
  }, [rows]);

  React.useEffect(() => {
    (listRef.current.querySelector('.grip') as HTMLElement)?.focus();
    const prev = previous.current;
    return () => prev && document.contains(prev) && prev.focus();
  }, []);

  const say = (key: string, list: Row[]) =>
    setAnnounce(
      localized(
        '%@: position %@ of %@',
        nameOf(key),
        list.findIndex((r) => r.key === key) + 1,
        list.length
      )
    );

  const onPointerDown = (e: React.PointerEvent, key: string) => {
    if (e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    (e.currentTarget as HTMLElement).focus();
    drag.current = { key, y0: e.clientY, y: e.clientY, top0: rowEl(key).offsetTop };
    setDragKey(key);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    d.y = e.clientY;
    const others = rows.filter((r) => r.key !== d.key);
    let index = others.findIndex((r) => {
      const rect = rowEl(r.key).getBoundingClientRect();
      return e.clientY < rect.top + rect.height / 2;
    });
    if (index === -1) index = others.length;
    if (others[index]?.key !== rows[rows.findIndex((r) => r.key === d.key) + 1]?.key) {
      setRows(moveTo(rows, d.key, index));
    } else {
      followPointer();
    }
  };

  const onPointerUp = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    const li = rowEl(d.key);
    setDragKey(null);
    li.style.transform = '';
    say(d.key, rows);
  };

  const onGripKey = (e: React.KeyboardEvent, key: string) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const at = rows.findIndex((r) => r.key === key);
    const to = at + (e.key === 'ArrowUp' ? -1 : 1);
    if (to < 0 || to >= rows.length) return;
    const next = moveTo(rows, key, to);
    refocus.current = key;
    setRows(next);
    say(key, next);
  };

  const toggle = (key: string) =>
    setRows(rows.map((r) => (r.key === key ? { ...r, visible: !r.visible } : r)));

  const onKeyDown = (e: React.KeyboardEvent) => {
    // Blocking: keys never reach the window behind.
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      onDone();
    } else if (e.key === 'Tab') {
      const focusable = Array.from(
        e.currentTarget.querySelectorAll('button:not(:disabled), input:not(:disabled)')
      ) as HTMLElement[];
      const at = focusable.indexOf(document.activeElement as HTMLElement);
      e.preventDefault();
      focusable[(at + (e.shiftKey ? -1 : 1) + focusable.length) % focusable.length].focus();
    }
  };

  return (
    <div
      className="nido-dialog-scrim"
      onKeyDown={onKeyDown}
      // A press that starts on the scrim cancels, like Escape; a drag released outside doesn't.
      onMouseDown={(e) => e.target === e.currentTarget && onDone()}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div
        className="nido-dialog nido-mailbox-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="nido-mailbox-dialog-title"
        aria-describedby="nido-mailbox-dialog-body"
      >
        <div className="nido-dialog-title" id="nido-mailbox-dialog-title">
          {localized('Choose & Reorder Mailboxes')}
        </div>
        <p className="nido-dialog-body" id="nido-mailbox-dialog-body">
          {localized(
            'Turn on the mailboxes you want under All Accounts and drag them into order. Each account’s own folders stay as they are.'
          )}
        </p>
        <p className="nido-mailbox-count">
          {visibleCount === 1
            ? localized('1 of %@ shown · keep at least one', rows.length)
            : localized('%@ of %@ shown', visibleCount, rows.length)}
        </p>
        <ul
          ref={listRef}
          className="nido-mailbox-list"
          aria-label={localized('Mailboxes')}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          {rows.map(({ key, visible }) => {
            const item = items[key];
            const id = `nido-mailbox-${key.replace(/[^\w-]/g, '-')}`;
            const account = key.startsWith('inbox:') && AccountStore.accountForId(key.slice(6));
            return (
              <li
                key={key}
                data-key={key}
                className={`${visible ? '' : 'off'}${dragKey === key ? ' dragging' : ''}`}
              >
                <button
                  type="button"
                  className="grip"
                  title={localized('Drag to reorder')}
                  aria-label={localized('Move %@ (up and down arrows)', item.name)}
                  onPointerDown={(e) => onPointerDown(e, key)}
                  onKeyDown={(e) => onGripKey(e, key)}
                >
                  <GripVertical size={16} strokeWidth={1.6} aria-hidden="true" />
                </button>
                {account ? (
                  <span className="dot" style={{ background: account.color || 'currentColor' }} />
                ) : (
                  <RetinaImg
                    name={item.iconName || 'folder.png'}
                    mode={RetinaImg.Mode.ContentIsMask}
                    aria-hidden="true"
                  />
                )}
                <label htmlFor={id}>{item.name}</label>
                <input
                  type="checkbox"
                  className="nido-mailbox-switch"
                  id={id}
                  checked={visible}
                  disabled={visible && visibleCount === 1}
                  onChange={() => toggle(key)}
                />
              </li>
            );
          })}
        </ul>
        <span className="sr-only" aria-live="polite">
          {announce}
        </span>
        <div className="nido-dialog-actions">
          <button
            type="button"
            className="nido-dialog-button ghost"
            onClick={() => {
              setRows(defaults);
              setAnnounce(localized('Default mailboxes and order'));
            }}
          >
            {localized('Reset')}
          </button>
          <span className="grow" />
          <button type="button" className="nido-dialog-button" onClick={() => onDone()}>
            {localized('Cancel')}
          </button>
          <button
            type="button"
            className="nido-dialog-button primary"
            onClick={() =>
              onDone({
                order: rows.map((r) => r.key),
                visible: rows.filter((r) => r.visible).map((r) => r.key),
              })
            }
          >
            {localized('Save')}
          </button>
        </div>
      </div>
    </div>
  );
}

// The dialog lists only the mailboxes of the current view (one account hides its own
// mailboxes, each view has its own account inboxes). The others keep their saved place and
// visibility; the listed ones take the slots they had, in their new order.
function mergeLayout(prev: MailboxLayout | null, next: MailboxLayout): MailboxLayout {
  if (!prev) return next;
  const listed = new Set(next.order);
  const queue = [...next.order];
  const order = prev.order.map((k) => (listed.has(k) ? queue.shift() : k)).concat(queue);
  const visible = order.filter((k) => (listed.has(k) ? next.visible : prev.visible).includes(k));
  return { order, visible };
}

export function showMailboxLayoutDialog(
  entries: { key: string; visible: boolean; item: ISidebarItem }[],
  defaultKeys: string[]
) {
  const host = document.createElement('div');
  host.className = 'nido-dialog-host';
  document.body.appendChild(host);
  const items = Object.fromEntries(entries.map((e) => [e.key, e.item]));
  const done = (layout?: MailboxLayout) => {
    ReactDOM.unmountComponentAtNode(host);
    host.remove();
    if (layout) saveLayout(mergeLayout(savedLayout(), layout));
  };
  ReactDOM.render(
    <MailboxLayoutDialog
      rows={entries.map(({ key, visible }) => ({ key, visible }))}
      defaults={arrange(defaultKeys, null)}
      items={items}
      onDone={done}
    />,
    host
  );
}
