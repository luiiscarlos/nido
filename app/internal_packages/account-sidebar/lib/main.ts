import { ComponentRegistry, WorkspaceStore } from 'mailspring-exports';
import AccountSidebar from './components/account-sidebar';
import SidebarToggle, { toggleSidebar } from './components/sidebar-toggle';
import { activateMboxExportRunner, deactivateMboxExportRunner } from './mbox-export-runner';

let commands: { dispose: () => void } | null = null;

export function activate(state) {
  ComponentRegistry.register(AccountSidebar, { location: WorkspaceStore.Location.RootSidebar });
  ComponentRegistry.register(SidebarToggle, {
    location: WorkspaceStore.Location.RootSidebar.Toolbar,
  });
  commands = AppEnv.commands.add(document.body, { 'window:toggle-sidebar': toggleSidebar });
  activateMboxExportRunner();
}

export function deactivate(state) {
  ComponentRegistry.unregister(AccountSidebar);
  ComponentRegistry.unregister(SidebarToggle);
  commands?.dispose();
  deactivateMboxExportRunner();
}
