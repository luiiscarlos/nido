import { ComponentRegistry, WorkspaceStore, Actions } from 'mailspring-exports';

import ActivityEventStore from './activity-event-store';
import Root from './root';

export function activate() {
  // Nido: Activity is reached from the app rail, not the sidebar or the toolbar.
  WorkspaceStore.defineSheet(
    'Activity',
    { root: true },
    { list: ['RootSidebar', 'ActivityContent'] }
  );

  ComponentRegistry.register(Root, {
    location: WorkspaceStore.Location.ActivityContent,
  });

  if (
    AppEnv.savedState &&
    AppEnv.savedState.perspective &&
    AppEnv.savedState.perspective.type === 'ActivityMailboxPerspective'
  ) {
    Actions.selectRootSheet(WorkspaceStore.Sheet.Activity);
  }

  ActivityEventStore.activate();
}

export function deactivate() {
  ComponentRegistry.unregister(Root);
}
