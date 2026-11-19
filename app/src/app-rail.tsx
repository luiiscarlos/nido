import React from 'react';
import { ipcRenderer } from 'electron';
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

const ICONS: Record<AppId, string> = {
  mail: 'M2 4h12v9H2zM2 4l6 5 6-5',
  calendar: 'M2.5 3.5h11v10h-11zM2.5 6.5h11M5.5 2v3M10.5 2v3',
  contacts:
    'M6 3a2.5 2.5 0 110 5 2.5 2.5 0 010-5zM1.5 13.5c.5-2.5 2.3-4 4.5-4s4 1.5 4.5 4M10.5 3a2.5 2.5 0 010 5M12 9.6c1.4.5 2.3 1.9 2.5 3.9',
  activity: 'M1.5 8h3l2-4.5 3 9 2-4.5h3',
  settings:
    'M8 5.8a2.2 2.2 0 110 4.4 2.2 2.2 0 010-4.4zM8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4',
};

const ActivityPerspectiveClass = () =>
  require('../internal_packages/activity/lib/activity-mailbox-perspective').default;
const activityPerspective = () =>
  new (ActivityPerspectiveClass())(FocusedPerspectiveStore.sidebarAccountIds());

const OPEN: Record<AppId, () => void> = {
  mail: () =>
    Actions.focusMailboxPerspective(
      MailboxPerspective.forInbox(FocusedPerspectiveStore.sidebarAccountIds())
    ),
  calendar: () => ipcRenderer.send('command', 'application:show-calendar'),
  contacts: () => ipcRenderer.send('command', 'application:show-contacts'),
  activity: () => Actions.focusMailboxPerspective(activityPerspective()),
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

  const button = (id: AppId, label: string) => (
    <button
      key={id}
      type="button"
      className="app-rail-btn"
      title={label}
      aria-label={label}
      aria-current={current === id ? 'page' : undefined}
      onClick={OPEN[id]}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d={ICONS[id]} />
      </svg>
    </button>
  );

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
