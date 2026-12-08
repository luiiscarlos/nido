import React from 'react';
import ReactDOM from 'react-dom';
import { ChevronRight, LucideIcon } from 'lucide-react';
import { localized, Utils } from 'mailspring-exports';

// Nido: the app's own popup menu, drawn in HTML with the theme tokens, in place of the
// native Windows menu. It takes the same templates as Electron's Menu (label, click, type,
// checked, enabled, visible, accelerator, role, submenu) and mirrors its small API
// (buildFromTemplate, append, popup), so a call site only swaps the class. On top of
// Electron's: a leading `icon`, `mixed` for a checkbox that is only partly on, `heading` for
// a small label over a group of rows, `keepOpen` for a row that applies without closing the menu
// (it redraws from `popup({ refresh })`), `detail` for secondary text on the right, and an
// optional title and search field above the rows (`popup({ title, search })`).
// As with a native menu, the press that closes it from outside does nothing else, so
// pressing the button that opened a menu only closes it.

type Template = Omit<Electron.MenuItemConstructorOptions, 'icon'> & {
  icon?: LucideIcon | React.ComponentType<any>;
  mixed?: boolean;
  // Not a row: names the group below it. Keyboard navigation skips it.
  heading?: boolean;
  keepOpen?: boolean;
  detail?: string;
};
type Item = Template | NidoMenuItem;

interface SearchOptions {
  placeholder: string;
  // Rows that depend on what was typed, appended after the matches (e.g. «Create "x"»).
  extra?: (query: string) => Template[];
}

export class NidoMenuItem {
  constructor(options: Template) {
    Object.assign(this, options);
  }
}

// Roles the app uses, run on the focused web contents like Electron would.
const ROLE_LABELS: Record<string, string> = {
  cut: 'Cut',
  copy: 'Copy',
  paste: 'Paste',
  pasteAndMatchStyle: 'Paste and Match Style',
  selectAll: 'Select All',
  undo: 'Undo',
  redo: 'Redo',
  delete: 'Delete',
};

// The pointer press that opened the menu: menus open where the user clicked, or under the
// button that was pressed.
let lastPress: { x: number; y: number; target: Element | null } = { x: 0, y: 0, target: null };
if (typeof document !== 'undefined') {
  const remember = (e: MouseEvent) => {
    lastPress = { x: e.clientX, y: e.clientY, target: e.target as Element };
  };
  document.addEventListener('mousedown', remember, true);
  document.addEventListener('contextmenu', remember, true);
}

const formatAccelerator = (accelerator?: Electron.Accelerator) =>
  accelerator
    ? String(accelerator)
        .replace(/CmdOrCtrl|CommandOrControl/g, 'Ctrl')
        .split('+')
        .join(' ')
    : '';

const visibleItems = (items: Template[]) => items.filter((i) => i.visible !== false);

interface MenuViewProps {
  items: Template[];
  x: number;
  y: number;
  // Right edge of the button the menu hangs from: when the menu doesn't fit on the right, it
  // lines its right edge up with the button's instead of flipping around `x`.
  anchorRight?: number;
  // Top edge of that button: a menu that doesn't fit below it opens above it.
  anchorTop?: number;
  onDone: () => void;
  depth?: number;
  autoFocus?: boolean;
  title?: string;
  search?: SearchOptions;
  refresh?: () => Template[];
  maxHeight?: number;
}

function MenuView({
  items: initialItems,
  x,
  y,
  anchorRight,
  anchorTop,
  onDone,
  depth = 0,
  autoFocus = depth === 0,
  title,
  search,
  refresh,
  maxHeight,
}: MenuViewProps) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [items, setItems] = React.useState(initialItems);
  const [pos, setPos] = React.useState({ left: x, top: y, up: false, flipped: false });
  const [openSub, setOpenSub] = React.useState<{
    index: number;
    x: number;
    y: number;
    focus?: boolean;
  } | null>(null);
  const [query, setQuery] = React.useState('');
  let shown = visibleItems(items);
  if (search && query) {
    const re = Utils.wordSearchRegExp(query);
    shown = shown
      .filter((i) => i.type !== 'separator' && re.test(i.label || ''))
      .concat(search.extra?.(query) || []);
  }
  const hasIcons = shown.some((i) => i.icon);

  // Keep the menu inside the window, flipping up or left when it would overflow.
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Layout size: getBoundingClientRect would read the scaled box of the entrance animation.
    const { offsetWidth: width, offsetHeight: height } = el;
    const flipFrom = anchorRight ?? x;
    const left = x + width > window.innerWidth - 8 ? Math.max(8, flipFrom - width) : x;
    let top = y;
    if (y + height > window.innerHeight - 8) {
      top =
        anchorTop !== undefined
          ? Math.max(8, anchorTop - height - 4)
          : Math.max(8, window.innerHeight - height - 8);
    }
    setPos({ left, top, up: top < y, flipped: left < x });
    // Focus starts on the checked option, as in a native select; the focus ring would
    // otherwise mark the first row as if it were the current choice.
    if (autoFocus) {
      const enabled = '[role=menuitem]:not([aria-disabled=true])';
      (
        (el.querySelector(':scope > .nido-menu-search') ||
          el.querySelector(`${enabled}[aria-checked=true]`) ||
          el.querySelector(enabled)) as HTMLElement
      )?.focus();
    }
  }, [x, y, anchorRight, anchorTop, autoFocus]);

  const run = (item: Template) => {
    if (item.enabled === false || item.type === 'separator' || item.heading) return;
    if (item.submenu) return;
    if (item.keepOpen) {
      item.click?.(item as any, require('@electron/remote').getCurrentWindow(), {} as any);
      if (refresh) setItems(refresh());
      return;
    }
    onDone();
    if (item.click) {
      item.click(item as any, require('@electron/remote').getCurrentWindow(), {} as any);
    } else if (item.role && ROLE_LABELS[item.role]) {
      const contents = require('@electron/remote').getCurrentWebContents();
      contents[item.role]();
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const buttons = Array.from(
      ref.current.querySelectorAll(
        ':scope > .nido-menu-search, :scope > [role=menuitem]:not([aria-disabled=true])'
      )
    ) as HTMLElement[];
    const at = buttons.indexOf(document.activeElement as HTMLElement);
    const focus = (i: number) => buttons[(i + buttons.length) % buttons.length]?.focus();
    const inField = e.target instanceof HTMLInputElement;
    if (e.key === 'ArrowDown') focus(at + 1);
    else if (e.key === 'ArrowUp') focus(at - 1);
    else if (e.key === 'Home' && !inField) focus(0);
    else if (e.key === 'End' && !inField) focus(buttons.length - 1);
    else if (e.key === 'Escape') onDone();
    else if (e.key === 'Enter' && inField) {
      const first = shown.find(
        (i) => i.type !== 'separator' && !i.heading && i.enabled !== false && !i.submenu
      );
      if (first) run(first);
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div
      ref={ref}
      className="nido-menu"
      role="menu"
      // Grows from the corner nearest its button, also when flipped up or left.
      style={
        {
          left: pos.left,
          top: pos.top,
          maxHeight,
          transformOrigin: `${pos.up ? 'bottom' : 'top'} ${pos.flipped ? 'right' : 'left'}`,
          '--nido-menu-dy': pos.up ? '2px' : '-2px',
        } as React.CSSProperties
      }
      onKeyDown={onKeyDown}
      onContextMenu={(e) => e.preventDefault()}
    >
      {title && (
        <div className="nido-menu-heading" role="presentation">
          {title}
        </div>
      )}
      {search && (
        <input
          className="nido-menu-search"
          type="text"
          spellCheck={false}
          placeholder={search.placeholder}
          aria-label={search.placeholder}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}
      {shown.map((item, index) => {
        if (item.type === 'separator') {
          // No separator at the edges or doubled up after hidden items.
          const prev = shown[index - 1];
          if (index === 0 || index === shown.length - 1 || !prev || prev.type === 'separator')
            return null;
          return <div key={index} className="nido-menu-separator" role="separator" />;
        }
        if (item.heading) {
          return (
            <div key={index} className="nido-menu-heading" role="presentation">
              {item.label}
            </div>
          );
        }
        const disabled = item.enabled === false;
        const label = (item.label || localized(ROLE_LABELS[item.role] || '')).replace(/&/g, '');
        const checked = (item.type === 'checkbox' || item.type === 'radio') && item.checked;
        const sub = item.submenu
          ? visibleItems(Array.isArray(item.submenu) ? item.submenu : (item.submenu as any).items)
          : null;
        return (
          <div
            key={index}
            role="menuitem"
            tabIndex={-1}
            aria-disabled={disabled || undefined}
            aria-checked={
              item.mixed
                ? 'mixed'
                : item.type === 'checkbox' || item.type === 'radio'
                  ? !!checked
                  : undefined
            }
            aria-haspopup={sub ? 'menu' : undefined}
            className={`nido-menu-item${checked ? ' checked' : ''}${item.mixed ? ' mixed' : ''}`}
            onMouseEnter={(e) => {
              if (!sub || disabled) return setOpenSub(null);
              const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
              setOpenSub({ index, x: r.right + 2, y: r.top - 6 });
            }}
            onClick={() => run(item)}
            onKeyDown={(e) => {
              if (sub && !disabled && (e.key === 'Enter' || e.key === 'ArrowRight')) {
                const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                setOpenSub({ index, x: r.right + 2, y: r.top - 6, focus: true });
              } else if (e.key === 'ArrowLeft' && depth > 0) {
                (e.currentTarget.parentElement.parentElement as HTMLElement).focus();
                e.stopPropagation();
                return;
              } else if (e.key === 'Enter' || e.key === ' ') {
                run(item);
              } else return;
              e.preventDefault();
              e.stopPropagation();
            }}
          >
            {item.icon ? (
              <item.icon
                className="nido-menu-icon"
                size={16}
                strokeWidth={1.6}
                aria-hidden="true"
              />
            ) : (
              hasIcons && <span className="nido-menu-icon" />
            )}
            <span className="nido-menu-label" title={label}>
              {label}
            </span>
            {(item.detail || item.accelerator) && (
              <span className="nido-menu-accelerator">
                {item.detail || formatAccelerator(item.accelerator)}
              </span>
            )}
            {sub && (
              <ChevronRight
                className="nido-menu-chevron"
                size={14}
                strokeWidth={1.6}
                aria-hidden="true"
              />
            )}
            {sub && openSub?.index === index && (
              <MenuView
                items={sub}
                x={openSub.x}
                y={openSub.y}
                onDone={onDone}
                depth={depth + 1}
                autoFocus={openSub.focus}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

let host: HTMLDivElement | null = null;
let teardown: (() => void) | null = null;

function closeMenu() {
  if (teardown) teardown();
}

interface PopupOptions {
  x?: number;
  y?: number;
  anchorRight?: number;
  anchorTop?: number;
  title?: string;
  search?: SearchOptions;
  refresh?: () => Template[];
  // A long list scrolls under its sticky heading past this height.
  maxHeight?: number;
}

// Swallows the click of a press that closed a menu (see onOutside).
const swallow = (e: MouseEvent) => {
  e.preventDefault();
  e.stopPropagation();
};

function showMenu(items: Template[], at?: PopupOptions) {
  closeMenu();
  if (visibleItems(items).length === 0 && !at?.search) return;
  const opener = lastPress.target?.closest?.('button, [role=button], .btn') || null;

  // Button menus hang under the pressed button; context menus open at the pointer.
  let x = at?.x;
  let y = at?.y;
  let anchorRight = at?.anchorRight;
  let anchorTop = at?.anchorTop;
  if (x === undefined || y === undefined) {
    if (opener && document.contains(opener)) {
      const r = opener.getBoundingClientRect();
      x = r.left;
      y = r.bottom + 4;
      anchorRight = r.right;
      anchorTop = r.top;
    } else {
      x = lastPress.x;
      y = lastPress.y;
    }
  }

  const returnFocus = document.activeElement as HTMLElement;
  host = document.createElement('div');
  host.className = 'nido-menu-host';
  document.body.appendChild(host);

  const onOutside = (e: MouseEvent) => {
    if (host?.contains(e.target as Node)) return;
    closeMenu();
    // A right click goes through, so it can open the context menu of what is under it.
    if (e.type !== 'mousedown') return;
    swallow(e);
    window.addEventListener('click', swallow, { capture: true, once: true });
    // A release elsewhere fires no click; don't let the swallow catch the next one.
    window.addEventListener(
      'mouseup',
      () => setTimeout(() => window.removeEventListener('click', swallow, true)),
      { capture: true, once: true }
    );
  };
  const onClose = (e: Event) => {
    if (!host?.contains(e.target as Node)) closeMenu();
  };
  // Defer so the press that opened the menu doesn't close it.
  const arm = setTimeout(() => {
    document.addEventListener('mousedown', onOutside, true);
    document.addEventListener('contextmenu', onOutside, true);
  }, 0);
  window.addEventListener('blur', onClose);
  window.addEventListener('resize', onClose);
  document.addEventListener('scroll', onClose, true);

  teardown = () => {
    clearTimeout(arm);
    document.removeEventListener('mousedown', onOutside, true);
    document.removeEventListener('contextmenu', onOutside, true);
    window.removeEventListener('blur', onClose);
    window.removeEventListener('resize', onClose);
    document.removeEventListener('scroll', onClose, true);
    const el = host;
    host = null;
    teardown = null;
    if (el) {
      ReactDOM.unmountComponentAtNode(el);
      el.remove();
    }
    if (returnFocus && document.contains(returnFocus)) returnFocus.focus();
  };

  ReactDOM.render(
    <MenuView
      items={items}
      x={x}
      y={y}
      anchorRight={anchorRight}
      anchorTop={anchorTop}
      onDone={closeMenu}
      title={at?.title}
      search={at?.search}
      refresh={at?.refresh}
      maxHeight={at?.maxHeight}
    />,
    host
  );
}

export class NidoMenu {
  items: Template[] = [];

  static buildFromTemplate(template: Item[]) {
    const menu = new NidoMenu();
    template.forEach((item) => menu.append(item));
    return menu;
  }

  append(item: Item) {
    this.items.push(item as Template);
  }

  popup(options: PopupOptions = {}) {
    showMenu(this.items, options);
  }

  closePopup() {
    closeMenu();
  }
}
