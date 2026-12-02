import React from 'react';
import { localized, DefaultClientHelper, SystemStartService } from 'mailspring-exports';
import { shell } from 'electron';

import ConfigSchemaItem from './config-schema-item';

interface DefaultMailClientItemState {
  defaultClient: boolean | 'unknown';
}

const DELAY_FOR_SHEET_ANIMATION = 25;

const helper = new DefaultClientHelper();
const service = new SystemStartService();

class DefaultMailClientItem extends React.Component<
  Record<string, unknown>,
  DefaultMailClientItemState
> {
  _mounted = false;

  state: DefaultMailClientItemState = { defaultClient: helper.available() ? false : 'unknown' };

  async componentDidMount() {
    this._mounted = true;

    if (helper.available()) {
      await Promise.delay(DELAY_FOR_SHEET_ANIMATION);
      if (!this._mounted) return;
      helper.isRegisteredForURLScheme('mailto', (registered) => {
        if (!this._mounted) return;
        this.setState({ defaultClient: registered instanceof Error ? 'unknown' : registered });
      });
    }
  }

  componentWillUnmount() {
    this._mounted = false;
  }

  toggleDefaultMailClient = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (this.state.defaultClient) {
      this.setState({ defaultClient: false });
      helper.resetURLScheme('mailto');
    } else {
      this.setState({ defaultClient: true });
      helper.registerForURLScheme('mailto');
    }
    event.target.blur();
  };

  render() {
    const label = (
      <div className="item-label">
        <label htmlFor="default-client">{localized('Use Nido as default mail client')}</label>
      </div>
    );
    // Windows doesn't always say which app handles mailto, so the row offers a button instead.
    if (this.state.defaultClient === 'unknown') {
      return (
        <div className="item">
          {label}
          <button
            type="button"
            id="default-client"
            className="btn"
            onClick={() => {
              if (process.platform === 'win32') {
                helper.registerForURLScheme('mailto');
              } else {
                shell.openExternal(
                  'https://getmailspring.com/docs/choose-mailspring-as-the-default-mail-client-on-linux'
                );
              }
            }}
          >
            {localized('Set as Default')}
          </button>
        </div>
      );
    }

    return (
      <div className="item">
        {label}
        <input
          type="checkbox"
          id="default-client"
          checked={this.state.defaultClient}
          onChange={this.toggleDefaultMailClient}
        />
      </div>
    );
  }
}

interface LaunchSystemStartItemState {
  launchOnStart: boolean | 'unavailable';
}

class LaunchSystemStartItem extends React.Component {
  _service = new SystemStartService();

  state: LaunchSystemStartItemState = { launchOnStart: 'unavailable' };

  _mounted: boolean;

  async componentDidMount() {
    this._mounted = true;

    const available = await service.checkAvailability();
    if (!this._mounted) return;

    if (available) {
      const launchOnStart = await service.doesLaunchOnSystemStart();
      if (!this._mounted) return;
      this.setState({ launchOnStart: launchOnStart });
    } else {
      this.setState({ launchOnStart: 'unavailable' });
    }
  }

  componentWillUnmount() {
    this._mounted = false;
  }

  _toggleLaunchOnStart = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (this.state.launchOnStart) {
      this.setState({ launchOnStart: false });
      service.dontLaunchOnSystemStart();
    } else {
      this.setState({ launchOnStart: true });
      service.configureToLaunchOnSystemStart();
    }
    event.target.blur();
  };

  render() {
    if (this.state.launchOnStart === 'unavailable') return false;

    return (
      <div className="item">
        <div className="item-label">
          <label htmlFor="launch-on-start">{localized('Launch on system start')}</label>
        </div>
        <input
          type="checkbox"
          id="launch-on-start"
          checked={this.state.launchOnStart}
          onChange={this._toggleLaunchOnStart}
        />
      </div>
    );
  }
}

const WorkspaceSection = (props: { config: any; configSchema: any }) => {
  return (
    <section>
      <DefaultMailClientItem />

      <LaunchSystemStartItem />

      <ConfigSchemaItem
        configSchema={props.configSchema.properties.workspace.properties.systemTray}
        keyPath="core.workspace.systemTray"
        config={props.config}
      />

      <ConfigSchemaItem
        configSchema={props.configSchema.properties.workspace.properties.showImportant}
        keyPath="core.workspace.showImportant"
        config={props.config}
      />

      <ConfigSchemaItem
        configSchema={props.configSchema.properties.workspace.properties.showUnreadForAllCategories}
        keyPath="core.workspace.showUnreadForAllCategories"
        config={props.config}
      />

      <ConfigSchemaItem
        configSchema={props.configSchema.properties.workspace.properties.use24HourClock}
        keyPath="core.workspace.use24HourClock"
        config={props.config}
      />

      <ConfigSchemaItem
        configSchema={props.configSchema.properties.workspace.properties.interfaceZoom}
        keyPath="core.workspace.interfaceZoom"
        config={props.config}
      />

      {process.platform === 'linux' && (
        <div className="platform-note">
          {localized(
            `"Launch on system start" only works in XDG-compliant desktop environments. To enable the Mailspring icon in the system tray, you may need to install libappindicator or libayatana-appindicator.`
          )}
        </div>
      )}
    </section>
  );
};

export default WorkspaceSection;
