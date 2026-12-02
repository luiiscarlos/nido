import { RovingTabIndexToolbar } from 'mailspring-component-kit';
import { localized } from 'mailspring-exports';
import React from 'react';
import { isWaylandSession } from '../../../../src/browser/is-wayland';
import { ConfigLike } from '../types';
import ConfigSchemaItem from './config-schema-item';

class AppearanceScaleSlider extends React.Component<
  { id: string; config: ConfigLike },
  { value: string }
> {
  static displayName = 'AppearanceScaleSlider';

  kp = `core.workspace.interfaceZoom`;

  constructor(props) {
    super(props);
    this.state = { value: props.config.get(this.kp) };
  }

  componentDidUpdate(prevProps: { id: string; config: ConfigLike }) {
    if (prevProps.config !== this.props.config) {
      this.setState({ value: this.props.config.get(this.kp) });
    }
  }

  render() {
    return (
      <div id={this.props.id} className="appearance-scale-slider">
        <span className="scale-small" aria-hidden="true">
          A
        </span>
        <label htmlFor="interface-zoom-slider" className="sr-only">
          {localized('Interface Scale')}
        </label>
        <input
          id="interface-zoom-slider"
          type="range"
          min={0.8}
          max={1.4}
          step={0.05}
          value={this.state.value}
          aria-label={localized('Interface Scale')}
          onChange={(e) => this.props.config.set(this.kp, e.target.value)}
        />
        <span className="scale-big" aria-hidden="true">
          A
        </span>
      </div>
    );
  }
}

class MenubarStylePicker extends React.Component<{ config: ConfigLike }> {
  kp = 'core.workspace.menubarStyle';

  onChangeMenubarStyle = (e: React.ChangeEvent<HTMLInputElement>) => {
    this.props.config.set(this.kp, e.target.value);
  };

  render() {
    if (process.platform !== 'linux') return null;

    const val = this.props.config.get(this.kp);

    const waylandNote = isWaylandSession()
      ? localized(
          '(Native menu bar may not appear on Wayland. A menu button will be shown as a fallback.)'
        )
      : '';

    const options = [
      ['default', localized('Default Window Controls and Menubar'), waylandNote],
      [
        'autohide',
        localized('Default Window Controls and Auto-hiding Menubar'),
        localized('(Requires supported window manager. Press `Alt` to show menu.)'),
      ],
      ['hamburger', localized('Custom Window Frame and Right-hand Menu'), ''],
    ];

    return (
      <section>
        <h4>{localized('Window Controls and Menus')}</h4>
        {options.map(([enumValue, description, comment], idx) => (
          <div key={enumValue} style={{ marginBottom: 10 }}>
            <label htmlFor={`radio${idx}`}>
              <input
                id={`radio${idx}`}
                type="radio"
                value={enumValue}
                name="menubarStyle"
                checked={val === enumValue}
                onChange={this.onChangeMenubarStyle}
              />
              {` ${description}`}
              {comment && (
                <div style={{ paddingLeft: 24, fontSize: '0.9em', opacity: 0.7 }}>{comment}</div>
              )}
            </label>
          </div>
        ))}
        <div className="platform-note" style={{ lineHeight: '23px' }}>
          <button
            type="button"
            className="btn btn-small"
            style={{ float: 'right' }}
            onClick={() => {
              console.log('laappearnceng section relaunch');
              require('@electron/remote').app.relaunch();
              require('@electron/remote').app.quit();
            }}
          >
            {localized('Relaunch')}
          </button>
          {localized('Relaunch to apply window changes.')}
        </div>
      </section>
    );
  }
}

// Nido: the reading pane applies as soon as it is picked, like the theme.
const LAYOUTS: [string, string][] = [
  ['split', localized('Right')],
  ['splitVertical', localized('Bottom')],
  ['list', localized('Hidden')],
];

const AppearanceModeSwitch = ({ config }: { config: ConfigLike }) => {
  const current = config.get('core.workspace.mode');
  return (
    <RovingTabIndexToolbar label={localized('Reading Pane')} className="appearance-layouts">
      {LAYOUTS.map(([mode, label]) => (
        <button
          type="button"
          key={mode}
          tabIndex={-1}
          aria-pressed={current === mode}
          onClick={() =>
            // The command names the current state, hence `off` to turn this mode on.
            current !== mode && AppEnv.commands.dispatch(`navigation:${mode}-mode-off`)
          }
        >
          <i className={`layout-${mode}`}>
            <b />
          </i>
          {label}
        </button>
      ))}
    </RovingTabIndexToolbar>
  );
};

export class TrayIconStylePicker extends React.Component<{ config: ConfigLike }> {
  kp = 'core.workspace.trayIconStyle';

  onChangeTrayIconStyle = (e: React.ChangeEvent<HTMLSelectElement>) => {
    this.props.config.set(this.kp, e.target.value);
  };

  render() {
    const val = this.props.config.get(this.kp) || 'blue';
    const options = [
      ['blue', localized('Blue icon for new and unread messages')],
      ['red', localized('Red icon for new and blue icon for unread messages')],
      ['none', localized('No unread status indication')],
    ];
    return (
      <div className="item">
        <div className="item-label">
          <label htmlFor="tray-icon-style">{localized('Tray icon for new messages')}</label>
        </div>
        <select id="tray-icon-style" value={val} onChange={this.onChangeTrayIconStyle}>
          {options.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
    );
  }
}

class TrayIconThemePicker extends React.Component<{ config: ConfigLike }> {
  kp = 'core.workspace.traySystemTheme';

  onChangeTrayIconTheme = (e: React.ChangeEvent<HTMLInputElement>) => {
    this.props.config.set(this.kp, e.target.value);
  };

  render() {
    if (process.platform !== 'linux') return null;

    const val = this.props.config.get(this.kp) || 'automatic';

    const options = [
      [
        'automatic',
        localized('Automatic'),
        localized('(Detect from system theme. On GNOME/Unity, assumes a dark tray background.)'),
      ],
      [
        'light',
        localized('Light tray background'),
        localized('(Use dark icons for a light tray.)'),
      ],
      ['dark', localized('Dark tray background'), localized('(Use light icons for a dark tray.)')],
    ];

    return (
      <section>
        <h4>{localized('Tray icon theme')}</h4>
        {options.map(([enumValue, description, comment], idx) => (
          <div key={enumValue} style={{ marginBottom: 10 }}>
            <label htmlFor={`tray-theme-radio${idx}`}>
              <input
                id={`tray-theme-radio${idx}`}
                type="radio"
                value={enumValue}
                name="traySystemTheme"
                checked={val === enumValue}
                onChange={this.onChangeTrayIconTheme}
              />
              {` ${description} `}
              {comment && (
                <div style={{ paddingLeft: 24, fontSize: '0.9em', opacity: 0.7 }}>{comment}</div>
              )}
            </label>
          </div>
        ))}
      </section>
    );
  }
}

class PreferencesAppearance extends React.Component<{ config: ConfigLike; configSchema: any }> {
  static displayName = 'PreferencesAppearance';

  onPickTheme = () => {
    AppEnv.commands.dispatch('window:launch-theme-picker');
  };

  render() {
    const { config, configSchema } = this.props;
    const theme = AppEnv.themes.getActiveThemeSetting().name;
    const themes: [string, string][] = [
      ['ui-automatic', localized('Like Windows')],
      ['ui-light', localized('Light')],
      ['ui-dark', localized('Dark')],
    ];
    return (
      <div className="container-general container-appearance">
        <section>
          <h4>{localized('Theme')}</h4>
          <div className="item">
            <div className="item-label">
              <label>{localized('Theme')}</label>
              <small>{localized('«Like Windows» follows the system mode.')}</small>
            </div>
            <div className="item-actions">
              <div className="segmented" role="radiogroup" aria-label={localized('Theme')}>
                {themes.map(([name, label]) => (
                  <button
                    type="button"
                    key={name}
                    role="radio"
                    aria-checked={theme === name}
                    onClick={() => AppEnv.themes.setActiveTheme(name)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button type="button" className="btn" onClick={this.onPickTheme}>
                {localized('Other themes...')}
              </button>
            </div>
          </div>
          <ConfigSchemaItem
            configSchema={configSchema.properties.appearance.properties.useSystemAccent}
            keyPath="core.appearance.useSystemAccent"
            config={config}
          />
        </section>
        <section>
          <h4>{localized('Window')}</h4>
          <div className="item item-stack">
            <div className="item-label">
              <label>{localized('Reading Pane')}</label>
            </div>
            <AppearanceModeSwitch config={config} />
          </div>
          <ConfigSchemaItem
            configSchema={configSchema.properties.appearance.properties.senderIcons}
            keyPath="core.appearance.senderIcons"
            config={config}
          />
          <div className="item item-stack">
            <div className="item-label">
              <label htmlFor="interface-zoom-slider">{localized('Scaling')}</label>
              <small>
                {localized(
                  'Scaling adjusts the entire UI, including icons, dividers, and text. Messages you send will still have the same font size. Decreasing scale significantly may make dividers and icons too small to click.'
                )}
              </small>
            </div>
            <AppearanceScaleSlider id="change-scale" config={config} />
          </div>
        </section>
        <MenubarStylePicker config={config} />
        <TrayIconThemePicker config={config} />
      </div>
    );
  }
}

export default PreferencesAppearance;
