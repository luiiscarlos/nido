/* eslint global-require: 0*/
import React from 'react';
import fs from 'fs';
import { localized } from 'mailspring-exports';
import ConfigSchemaItem from './config-schema-item';
import WorkspaceSection from './workspace-section';
import SendingSection from './sending-section';
import LanguageSection from './language-section';
import { ConfigLike, ConfigSchemaLike } from '../types';

class PreferencesGeneral extends React.Component<{
  config: ConfigLike;
  configSchema: ConfigSchemaLike;
}> {
  static displayName = 'PreferencesGeneral';

  _onReboot = () => {
    console.log('general relaunch');
    const app = require('@electron/remote').app;
    app.relaunch();
    app.quit();
  };

  _onResetEmailsThatIgnoreWarnings = () => {
    localStorage.removeItem('recipientWarningBlacklist');
  };

  _onResetAccountsAndSettings = async () => {
    const chosen = await require('mailspring-component-kit').showNidoDialog({
      kind: 'danger',
      defaultId: 1,
      cancelId: 0,
      message: localized('Are you sure?'),
      buttons: [localized('Cancel'), localized('Reset')],
    });

    if (chosen === 1) {
      fs.rm(AppEnv.getConfigDirPath(), { recursive: true, force: true }, (err) => {
        if (err) {
          return AppEnv.showErrorDialog(
            localized(
              `Could not reset accounts and settings. Please delete the folder %@ manually.\n\n%@`,
              AppEnv.getConfigDirPath(),
              err.toString()
            )
          );
        }
        this._onReboot();
      });
    }
  };

  _onResetEmailCache = () => {
    const ipc = require('electron').ipcRenderer;
    ipc.send('command', 'application:reset-database', {});
  };

  render() {
    return (
      <div className="container-general">
        <div className="two-columns-flexbox">
          <div style={{ flex: 1 }}>
            <WorkspaceSection config={this.props.config} configSchema={this.props.configSchema} />
            <LanguageSection config={this.props.config} configSchema={this.props.configSchema} />
          </div>
          <div style={{ width: 30 }} />
          <div style={{ flex: 1 }}>
            <ConfigSchemaItem
              configSchema={this.props.configSchema.properties.reading}
              keyName={localized('Reading')}
              keyPath="core.reading"
              config={this.props.config}
            />
          </div>
        </div>
        <div className="two-columns-flexbox" style={{ paddingTop: 30 }}>
          <div style={{ flex: 1 }}>
            <SendingSection config={this.props.config} configSchema={this.props.configSchema} />
            <button
              type="button"
              className="btn"
              onClick={this._onResetEmailsThatIgnoreWarnings}
              style={{ marginLeft: 0, marginTop: 5 }}
            >
              {localized('Reset Emails that Ignore Warnings')}
            </button>
          </div>
          <div style={{ width: 30 }} />
          <div style={{ flex: 1 }}>
            <ConfigSchemaItem
              configSchema={this.props.configSchema.properties.composing}
              keyName={localized('Composing')}
              keyPath="core.composing"
              config={this.props.config}
            />
          </div>
        </div>

        <div className="two-columns-flexbox" style={{ paddingTop: 30 }}>
          <div style={{ flex: 1 }}>
            <ConfigSchemaItem
              configSchema={this.props.configSchema.properties.notifications}
              keyName={localized('Notifications')}
              keyPath="core.notifications"
              config={this.props.config}
            />
          </div>
          <div style={{ width: 30 }} />
          <div style={{ flex: 1 }}>
            <ConfigSchemaItem
              configSchema={this.props.configSchema.properties.attachments}
              keyName={localized('Attachments')}
              keyPath="core.attachments"
              config={this.props.config}
            />
          </div>
        </div>

        <div className="local-data">
          <h4>{localized('Local Data')}</h4>
          <button
            type="button"
            className="btn"
            onClick={this._onResetEmailCache}
            style={{ marginLeft: 0 }}
          >
            {localized('Reset Cache')}
          </button>
          <button type="button" className="btn" onClick={this._onResetAccountsAndSettings}>
            {localized('Reset Accounts and Settings')}
          </button>
        </div>
      </div>
    );
  }
}

export default PreferencesGeneral;
