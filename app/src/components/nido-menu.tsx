import React from 'react';
import ReactDOM from 'react-dom';
import { ChevronRight } from 'lucide-react';
import { localized } from 'mailspring-exports';

// Nido: the app's own popup menu, drawn in HTML with the theme tokens, in place of the
// native Windows menu. It takes the same templates as Electron's Menu (label, click, type,
// checked, enabled, visible, accelerator, role, submenu) and mirrors its small API
// (buildFromTemplate, append, popup), so a call site only swaps the class.

type Template = Electron.MenuItemConstructorOptions;
type Item = Template | NidoMenuItem;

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
  onDone: () => void;
  depth?: number;
  autoFocus?: boolean;
}

function MenuView({
  items,
  x,
  y,
  anchorRight,
  onDone,
  depth = 0,
  autoFocus = depth === 0,
}: MenuViewProps) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [pos, setPos] = React.useState({ left: x, top: y });
  const [openSub, setOpenSub] = React.useState<{
    index: number;
    x: number;
    y: number;
    focus?: boolean;
  } | null>(null);
  const shown = visibleItems(items);

  // Keep the menu inside the window, flipping up or left when it would overflow.
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    const flipFrom = anchorRight ?? x;
    const left = x + width > window.innerWidth - 8 ? Math.max(8, flipFrom - width) : x;
    const top =
      y + height > window.innerHeight - 8 ? Math.max(8, window.innerHeight - height - 8) : y;
    setPos({ left, top });
    if (autoFocus) {
      (el.querySelector('[role=menuitem]:not([aria-disabled=true])') as HTMLElement)?.focus();
    }
  }, [x, y, anchorRight, autoFocus]);

  const run = (item: Template) => {
    if (item.enabled === false || item.type === 'separator') return;
    if (item.submenu) return;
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
      ref.current.querySelectorAll(':scope > [role=menuitem]:not([aria-disabled=true])')
    ) as HTMLElement[];
    const at = buttons.indexOf(document.activeElement as HTMLElement);
    const focus = (i: number) => buttons[(i + buttons.length) % buttons.length]?.focus();
    if (e.key === 'ArrowDown') focus(at + 1);
    else if (e.key === 'ArrowUp') focus(at - 1);
    else if (e.key === 'Home') focus(0);
    else if (e.key === 'End') focus(buttons.length - 1);
    else if (e.key === 'Escape') onDone();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div
      ref={ref}
      className="nido-menu"
      role="menu"
      style={{ left: pos.left, top: pos.top }}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => e.preventDefault()}
    >
      {shown.map((item, index) => {
        if (item.type === 'separator') {
          // No separator at the edges or doubled up after hidden items.
          const prev = shown[index - 1];
          if (index === 0 || index === shown.length - 1 || !prev || prev.type === 'separator')
            return null;
          return <div key={index} className="nido-menu-separator" role="separator" />;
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
            aria-checked={item.type === 'checkbox' || item.type === 'radio' ? !!checked : undefined}
            aria-haspopup={sub ? 'menu' : undefined}
            className={`nido-menu-item${checked ? ' checked' : ''}`}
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
            <span className="nido-menu-label">{label}</span>
            {item.accelerator && (
              <span className="nido-menu-accelerator">{formatAccelerator(item.accelerator)}</span>
            )}
            {sub && <ChevronRight size={14} strokeWidth={1.6} aria-hidden="true" />}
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

function showMenu(items: Template[], at?: { x?: number; y?: number; anchorRight?: number }) {
  closeMenu();
  if (visibleItems(items).length === 0) return;

  // Button menus hang under the pressed button; context menus open at the pointer.
  let x = at?.x;
  let y = at?.y;
  let anchorRight = at?.anchorRight;
  if (x === undefined || y === undefined) {
    const button = lastPress.target?.closest?.('button, [role=button], .btn');
    if (button && document.contains(button)) {
      const r = button.getBoundingClientRect();
      x = r.left;
      y = r.bottom + 4;
      anchorRight = r.right;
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
    if (!host?.contains(e.target as Node)) closeMenu();
  };
  const onClose = () => closeMenu();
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
    <MenuView items={items} x={x} y={y} anchorRight={anchorRight} onDone={closeMenu} />,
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

  popup(options: { x?: number; y?: number; anchorRight?: number } = {}) {
    showMenu(this.items, options);
  }

  closePopup() {
    closeMenu();
  }
}
