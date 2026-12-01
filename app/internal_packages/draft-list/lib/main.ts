import { WorkspaceStore, ComponentRegistry, Actions } from 'mailspring-exports';
import DraftList from './draft-list';
import DraftDetail from './draft-detail';
import DraftListToolbar from './draft-list-toolbar';
import DraftListSendStatus from './draft-list-send-status';
import { DraftDeleteButton } from './draft-toolbar-buttons';

export function activate() {
  WorkspaceStore.defineSheet(
    'Drafts',
    { root: true },
    {
      list: ['RootSidebar', 'DraftList'],
      split: ['RootSidebar', 'DraftList', 'DraftDetail'],
      splitVertical: ['RootSidebar', 'DraftList', 'DraftDetail'],
    }
  );
  // In the single-panel layout an open draft takes the whole view, like an open thread.
  WorkspaceStore.defineSheet('Draft', {}, { list: ['DraftDetail'] });
  if (
    AppEnv.savedState.perspective &&
    AppEnv.savedState.perspective.type === 'DraftsMailboxPerspective'
  ) {
    Actions.selectRootSheet(WorkspaceStore.Sheet.Drafts);
  }

  ComponentRegistry.register(DraftList, { location: WorkspaceStore.Location.DraftList });
  ComponentRegistry.register(DraftDetail, { location: WorkspaceStore.Location.DraftDetail });
  ComponentRegistry.register(DraftListToolbar, {
    location: WorkspaceStore.Location.DraftList.Toolbar,
  });
  ComponentRegistry.register(DraftDeleteButton, { role: 'DraftActionsToolbarButton' });
  ComponentRegistry.register(DraftListSendStatus, { role: 'DraftList:DraftStatus' });
}

export function deactivate() {
  ComponentRegistry.unregister(DraftList);
  ComponentRegistry.unregister(DraftDetail);
  ComponentRegistry.unregister(DraftListToolbar);
  ComponentRegistry.unregister(DraftDeleteButton);
  ComponentRegistry.unregister(DraftListSendStatus);
}
