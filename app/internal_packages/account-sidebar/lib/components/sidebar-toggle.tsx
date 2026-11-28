import React from 'react';
import { localized, Actions, WorkspaceStore } from 'mailspring-exports';
import { PanelLeft } from 'lucide-react';

export function toggleSidebar() {
  // Ctrl+B is also Bold: inside a text field the keystroke belongs to the editor.
  if (document.activeElement?.closest('input, textarea, [contenteditable="true"]')) return;
  // Only the mail views with a sidebar draw the toggle (sheet.tsx).
  if (!document.querySelector('.item-sidebar-toggle')) return;
  Actions.toggleWorkspaceLocationHidden(WorkspaceStore.Location.RootSidebar);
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
        onClick={() => Actions.toggleWorkspaceLocationHidden(WorkspaceStore.Location.RootSidebar)}
      >
        <PanelLeft size={16} strokeWidth={1.6} aria-hidden="true" />
      </button>
    );
  }
}
