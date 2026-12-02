/* eslint global-require: 0 */
import {
  localized,
  Actions,
  AccountStore,
  PreferencesUIStore,
  WorkspaceStore,
  ComponentRegistry,
} from 'mailspring-exports';

import PreferencesRoot from './preferences-root';

export function activate() {
  PreferencesUIStore.registerPreferencesTab(
    new PreferencesUIStore.TabItem({
      tabId: 'General',
      displayName: localized('General'),
      componentClassFn: () => require('./tabs/preferences-general').default,
      order: 1,
    })
  );
  PreferencesUIStore.registerPreferencesTab(
    new PreferencesUIStore.TabItem({
      tabId: 'Accounts',
      displayName: localized('Accounts'),
      componentClassFn: () => require('./tabs/preferences-accounts').default,
      order: 2,
    })
  );
  PreferencesUIStore.registerPreferencesTab(
    new PreferencesUIStore.TabItem({
      tabId: 'Subscription',
      displayName: localized('Subscription'),
      componentClassFn: () => require('./tabs/preferences-identity').default,
      order: 3,
    })
  );
  PreferencesUIStore.registerPreferencesTab(
    new PreferencesUIStore.TabItem({
      tabId: 'Appearance',
      displayName: localized('Appearance'),
      componentClassFn: () => require('./tabs/preferences-appearance').default,
      order: 4,
    })
  );
  PreferencesUIStore.registerPreferencesTab(
    new PreferencesUIStore.TabItem({
      tabId: 'Shortcuts',
      displayName: localized('Shortcuts'),
      componentClassFn: () => require('./tabs/preferences-keymaps').default,
      order: 5,
    })
  );
  PreferencesUIStore.registerPreferencesTab(
    new PreferencesUIStore.TabItem({
      tabId: 'Mail Rules',
      displayName: localized('Mail Rules'),
      componentClassFn: () => require('./tabs/preferences-mail-rules').default,
      order: 6,
    })
  );

  const sections = () => require('./tabs/preferences-sections');
  [
    ['Reading', localized('Reading'), () => sections().PreferencesReading],
    ['Sending', localized('Composing & Sending'), () => sections().PreferencesSending],
    ['Notifications', localized('Notifications'), () => sections().PreferencesNotifications],
    ['Advanced', localized('Advanced'), () => sections().PreferencesAdvanced],
    ['About', localized('About'), () => sections().PreferencesAbout],
  ].forEach(([tabId, displayName, componentClassFn]: [string, string, () => any], i) => {
    PreferencesUIStore.registerPreferencesTab(
      new PreferencesUIStore.TabItem({ tabId, displayName, componentClassFn, order: 7 + i })
    );
  });

  WorkspaceStore.defineSheet(
    'Preferences',
    {},
    {
      list: ['Preferences'],
      split: ['Preferences'],
      splitVertical: ['Preferences'],
    }
  );

  ComponentRegistry.register(PreferencesRoot, {
    location: WorkspaceStore.Location.Preferences,
  });

  // Nido: with no accounts the main window opens on Accounts with the add-account flow.
  if (AppEnv.isMainWindow() && AccountStore.accounts().length === 0) {
    require('../../onboarding/lib/onboarding-store').default.startEmbedded({ firstRun: true });
    Actions.switchPreferencesTab('Accounts');
    Actions.openPreferences();
  }
}

export function deactivate() {}

export function serialize() {
  return this.state;
}
