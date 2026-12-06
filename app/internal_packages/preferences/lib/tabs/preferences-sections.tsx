/* eslint global-require: 0*/
import React from 'react';
import fs from 'fs';
import { ipcRenderer, shell } from 'electron';
import { localized } from 'mailspring-exports';
import ConfigSchemaItem from './config-schema-item';
import SendingSection from './sending-section';
import { TrayIconStylePicker } from './preferences-appearance';
import { ConfigLike, ConfigSchemaLike } from '../types';

// Nido: the pages split out of General (Reading, Sending, Notifications) and the two pages that
// hold what was in the app menu (Advanced: Developer and local data; About: help and license).

type TabProps = { config: ConfigLike; configSchema: ConfigSchemaLike };

const Row = ({ title, note, children }: { title: string; note?: string; children: any }) => (
  <div className="item">
    <div className="item-label">
      <label>{title}</label>
      {note ? <small>{note}</small> : null}
    </div>
    {children}
  </div>
);

const Action = ({
  label,
  onClick,
  danger,
}: {
  label: string;
  onClick: () => void;
  danger?: boolean;
}) => (
  <button type="button" className={`btn${danger ? ' is-danger' : ''}`} onClick={onClick}>
    {label}
  </button>
);

const appCommand = (command: string) => ipcRenderer.send('command', command, {});
const windowCommand = (command: string) => AppEnv.commands.dispatch(command);

export const PreferencesReading = ({ config, configSchema }: TabProps) => (
  <div className="container-general">
    <ConfigSchemaItem
      configSchema={configSchema.properties.reading}
      keyPath="core.reading"
      config={config}
    />
  </div>
);

export const PreferencesSending = ({ config, configSchema }: TabProps) => (
  <div className="container-general">
    <ConfigSchemaItem
      configSchema={configSchema.properties.composing}
      keyName={localized('Composing')}
      keyPath="core.composing"
      config={config}
    />
    <SendingSection config={config} configSchema={configSchema} />
    <section>
      <Row
        title={localized('Reset Emails that Ignore Warnings')}
        note={localized('Recipients you chose to ignore warnings for will warn again.')}
      >
        <Action
          label={localized('Reset')}
          onClick={() => localStorage.removeItem('recipientWarningBlacklist')}
        />
      </Row>
    </section>
  </div>
);

export const PreferencesNotifications = ({ config, configSchema }: TabProps) => (
  <div className="container-general">
    <ConfigSchemaItem
      configSchema={configSchema.properties.notifications}
      keyPath="core.notifications"
      config={config}
    />
    <section>
      <TrayIconStylePicker config={config} />
    </section>
  </div>
);

const relaunch = () => {
  const app = require('@electron/remote').app;
  app.relaunch();
  app.quit();
};

const resetAccountsAndSettings = async () => {
  const chosen = await require('mailspring-component-kit').showNidoDialog({
    kind: 'danger',
    defaultId: 1,
    cancelId: 0,
    message: localized('Are you sure?'),
    buttons: [localized('Cancel'), localized('Reset')],
  });
  if (chosen !== 1) return;
  fs.rm(AppEnv.getConfigDirPath(), { recursive: true, force: true }, (err) => {
    if (err) {
      AppEnv.showErrorDialog(
        localized(
          `Could not reset accounts and settings. Please delete the folder %@ manually.\n\n%@`,
          AppEnv.getConfigDirPath(),
          err.toString()
        )
      );
      return;
    }
    relaunch();
  });
};

export const PreferencesAdvanced = () => (
  <div className="container-general">
    <section>
      <h4>{localized('Local Data')}</h4>
      <Row
        title={localized('Reset Cache')}
        note={localized('Deletes the local cache and syncs every account again.')}
      >
        <Action
          label={localized('Reset')}
          onClick={() => appCommand('application:reset-database')}
        />
      </Row>
      <Row title={localized('Reset Accounts and Settings')}>
        <Action label={localized('Reset')} onClick={resetAccountsAndSettings} danger />
      </Row>
    </section>
    <section>
      <h4>{localized('Developer')}</h4>
      <Row title={localized('Toggle Developer Tools')}>
        <Action
          label={localized('Open')}
          onClick={() => windowCommand('window:toggle-dev-tools')}
        />
      </Row>
      <Row title={localized('Reload')}>
        <Action label={localized('Reload')} onClick={() => windowCommand('window:reload')} />
      </Row>
      <Row
        title={localized('Run with Debug Flags')}
        note={AppEnv.inDevMode() ? localized('On') : localized('Off')}
      >
        <Action
          label={localized('Relaunch')}
          onClick={() => appCommand('application:toggle-dev')}
        />
      </Row>
      <Row title={localized('Open Mailsync Logs')}>
        <Action
          label={localized('Open')}
          onClick={() => windowCommand('window:open-mailsync-logs')}
        />
      </Row>
      <Row title={localized('Plugins')}>
        <div className="item-actions">
          <Action
            label={localized('Install a Plugin') + '...'}
            onClick={() => windowCommand('window:install-package')}
          />
          <Action
            label={localized('Create a Plugin') + '...'}
            onClick={() => windowCommand('window:create-package')}
          />
        </div>
      </Row>
      <Row title={localized('Toggle Screenshot Mode')}>
        <Action
          label={localized('Toggle')}
          onClick={() => windowCommand('window:toggle-screenshot-mode')}
        />
      </Row>
      <Row title={localized('Toggle Component Regions')}>
        <Action
          label={localized('Toggle')}
          onClick={() => windowCommand('window:toggle-component-regions')}
        />
      </Row>
    </section>
  </div>
);

export const PreferencesAbout = () => (
  <div className="container-general">
    <div className="preferences-about">
      <h4>Nido {AppEnv.getVersion().split('-')[0]}</h4>
      {/* Nido is a fork frozen at this Mailspring tag (docs/nido/anotaciones.md) */}
      <p>{localized('Modified version of Mailspring %@ by Foundry 376, LLC', '1.26.2')}</p>
    </div>
    <section>
      <Row title={localized('Help')}>
        <Action label={localized('Open')} onClick={() => appCommand('application:view-help')} />
      </Row>
      <Row title={localized('Getting Started Guide')}>
        <Action
          label={localized('Open')}
          onClick={() => appCommand('application:view-getting-started')}
        />
      </Row>
      <Row title={localized('Mailspring Community')}>
        <Action
          label={localized('Open')}
          onClick={() => appCommand('application:view-community')}
        />
      </Row>
      <Row title={localized('Source Code')} note="GitHub">
        <Action
          label={localized('Open')}
          onClick={() => shell.openExternal('https://github.com/luiiscarlos/nido')}
        />
      </Row>
      <Row title={localized('License')} note="GPL v3">
        <Action
          label={localized('View License')}
          onClick={() => appCommand('application:view-license')}
        />
      </Row>
    </section>
  </div>
);
