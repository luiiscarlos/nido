import React from 'react';
import { ipcRenderer } from 'electron';
import { Activity, Calendar, Mail, Settings, Users } from 'lucide-react';
import {
  Actions,
  FocusedPerspectiveStore,
  MailboxPerspective,
  WorkspaceStore,
  localized,
} from 'mailspring-exports';

// Nido's app rail (main window only): replaces the app menu and the Activity toolbar
// button. Every target already exists in Mailspring; the rail only reaches it.
type AppId = 'mail' | 'calendar' | 'contacts' | 'activity' | 'settings';

const ICONS: Record<AppId, React.ComponentType<any>> = {
  mail: Mail,
  calendar: Calendar,
  contacts: Users,
  activity: Activity,
  settings: Settings,
};

const ActivityPerspectiveClass = () =>
  require('../internal_packages/activity/lib/activity-mailbox-perspective').default;
const activityPerspective = () =>
  new (ActivityPerspectiveClass())(FocusedPerspectiveStore.sidebarAccountIds());

// Settings is a sheet pushed on top; focusing the perspective that is already current
// changes nothing, so leave Settings explicitly first.
const leaveSettings = () => {
  if (WorkspaceStore.topSheet()?.id === 'Preferences') Actions.popSheet();
};

const OPEN: Record<AppId, () => void> = {
  mail: () => {
    leaveSettings();
    Actions.focusMailboxPerspective(
      MailboxPerspective.forInbox(FocusedPerspectiveStore.sidebarAccountIds())
    );
  },
  calendar: () => ipcRenderer.send('command', 'application:show-calendar'),
  contacts: () => ipcRenderer.send('command', 'application:show-contacts'),
  activity: () => {
    leaveSettings();
    Actions.focusMailboxPerspective(activityPerspective());
  },
  settings: () => Actions.openPreferences(),
};

function currentApp(): AppId {
  if (WorkspaceStore.topSheet()?.id === 'Preferences') return 'settings';
  if (FocusedPerspectiveStore.current() instanceof ActivityPerspectiveClass()) return 'activity';
  return 'mail';
}

export default function AppRail() {
  const [current, setCurrent] = React.useState<AppId>(currentApp);
  React.useEffect(() => {
    const update = () => setCurrent(currentApp());
    const subs = [FocusedPerspectiveStore.listen(update), WorkspaceStore.listen(update)];
    return () => subs.forEach((unsubscribe) => unsubscribe());
  }, []);

  const button = (id: AppId, label: string) => {
    const Icon = ICONS[id];
    return (
    <button
      key={id}
      type="button"
      className="app-rail-btn"
      title={label}
      aria-label={label}
      aria-current={current === id ? 'page' : undefined}
      onClick={OPEN[id]}
    >
      <Icon size={18} strokeWidth={current === id ? 1.9 : 1.6} aria-hidden="true" />
    </button>
    );
  };

  return (
    <nav className="app-rail" aria-label={localized('Applications')}>
      {button('mail', localized('Mail'))}
      {button('calendar', localized('Calendar'))}
      {button('contacts', localized('Contacts'))}
      {button('activity', localized('Activity'))}
      <span className="app-rail-gap" />
      {button('settings', localized('Preferences'))}
    </nav>
  );
}
