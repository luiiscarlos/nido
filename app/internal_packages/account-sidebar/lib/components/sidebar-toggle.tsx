import React from 'react';
import { localized, Actions, WorkspaceStore } from 'mailspring-exports';
import { PanelLeft } from 'lucide-react';

// Mirrors @duration-base and @ease-nido (ui-variables.less), so every fold feels the same.
const DURATION = 200;
const EASING = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

const flip = () => Actions.toggleWorkspaceLocationHidden(WorkspaceStore.Location.RootSidebar);
const sidebarColumn = () => document.querySelector<HTMLElement>('.column-RootSidebar');

// Slides the column's width while its content keeps its own width, so the content is
// clipped instead of reflowing. Inline styles win over ResizableRegion's until restored.
function slideWidth(column: HTMLElement, from: number, to: number, done: () => void) {
  const content = column.firstElementChild as HTMLElement;
  const saved = { width: column.style.width, minWidth: column.style.minWidth };
  content.style.width = `${Math.max(from, to)}px`;
  column.style.overflow = 'hidden';
  column.style.minWidth = '0';
  column.style.transition = 'none';
  column.style.width = `${from}px`;
  column.getBoundingClientRect();
  column.style.transition = `width ${DURATION}ms ${EASING}`;
  column.style.width = `${to}px`;

  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    done();
    // A collapsed column is about to unmount; restoring its width first would flash it back.
    if (to === 0) return;
    Object.assign(column.style, { ...saved, overflow: '', transition: '' });
    content.style.width = '';
  };
  column.addEventListener('transitionend', finish, { once: true });
  // transitionend never fires if the column unmounts or the window is hidden mid-slide.
  setTimeout(finish, DURATION + 100);
}

function toggle() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    flip();
    return;
  }
  const column = sidebarColumn();
  if (column) {
    // Collapse: slide to zero, then hide (hiding unmounts the column).
    slideWidth(column, column.offsetWidth, 0, flip);
    return;
  }
  // Expand: show, then slide from zero as soon as the column is in the DOM. rAF runs before
  // the frame that would paint it at full width.
  flip();
  let frames = 10;
  const expand = () => {
    const shown = sidebarColumn();
    if (shown) slideWidth(shown, 0, shown.offsetWidth, () => {});
    else if (--frames > 0) requestAnimationFrame(expand);
  };
  requestAnimationFrame(expand);
}

export function toggleSidebar() {
  // Ctrl+B is also Bold: inside a text field the keystroke belongs to the editor.
  if (document.activeElement?.closest('input, textarea, [contenteditable="true"]')) return;
  // Only the mail views with a sidebar draw the toggle (sheet.tsx).
  if (!document.querySelector('.item-sidebar-toggle')) return;
  toggle();
}

export default class SidebarToggle extends React.Component<{
  data?: { columns: { [mode: string]: { id: string }[] } };
}> {
  static displayName = 'SidebarToggle';

  unlisten?: () => void;

  componentDidMount() {
    this.unlisten = WorkspaceStore.listen(() => this.forceUpdate());
  }

  componentWillUnmount() {
    this.unlisten?.();
  }

  render() {
    // The one-panel reader has no sidebar to show or hide.
    const columns = this.props.data?.columns[WorkspaceStore.layoutMode()] || [];
    if (!columns.some((c) => c.id === 'RootSidebar')) return null;
    const hidden = WorkspaceStore.isLocationHidden(WorkspaceStore.Location.RootSidebar);
    const label = `${localized(hidden ? 'Show sidebar' : 'Hide sidebar')} (Ctrl+B)`;
    return (
      <button
        className="btn btn-toolbar item-sidebar-toggle"
        title={label}
        aria-label={label}
        aria-expanded={!hidden}
        onClick={toggle}
      >
        <PanelLeft size={16} strokeWidth={1.6} aria-hidden="true" />
      </button>
    );
  }
}
