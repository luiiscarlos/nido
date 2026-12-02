import React from 'react';
import { NidoSelect } from 'mailspring-component-kit';
import _ from 'underscore';
import _str from 'underscore.string';
import { ConfigLike, ConfigSchemaLike } from '../types';

/*
This component renders input controls for a subtree of the Mailspring config-schema
and reads/writes current values using the `config` prop, which is expected to
be an instance of the config provided by `ConfigPropContainer`.

The config schema follows the JSON Schema standard: http://json-schema.org/
*/
interface ConfigSchemaItemProps {
  keyName?: string;
  keyPath: string;
  config: ConfigLike;
  configSchema: ConfigSchemaLike;
}

class ConfigSchemaItem extends React.Component<ConfigSchemaItemProps> {
  static displayName = 'ConfigSchemaItem';

  _appliesToPlatform() {
    if (!this.props.configSchema.platforms) {
      return true;
    } else if (this.props.configSchema.platforms.indexOf(process.platform) !== -1) {
      return true;
    }
    return false;
  }

  _onChangeChecked = (event: React.ChangeEvent<HTMLInputElement>) => {
    this.props.config.toggle(this.props.keyPath);
    event.target.blur();
  };

  render() {
    if (!this._appliesToPlatform()) return false;

    // In the future, we may add an option to reveal "advanced settings"
    if (this.props.configSchema.advanced) return false;

    const { configSchema, keyPath, config } = this.props;

    if (configSchema.type === 'object') {
      const note = configSchema.note ? <p className="item-note">{configSchema.note}</p> : null;
      return (
        <section>
          {/* Nido: a page made of one section has no keyName; its title is the page's */}
          {this.props.keyName ? <h4>{_str.humanize(this.props.keyName)}</h4> : null}
          {Object.entries(configSchema.properties).map(([key, value]) => (
            <ConfigSchemaItem
              key={key}
              keyName={key}
              keyPath={`${keyPath}.${key}`}
              configSchema={value}
              config={config}
            />
          ))}
          {note}
        </section>
      );
    }

    // Nido: one row per setting, the name (and its note) on the left and the control on the right.
    const title = String(configSchema.title || '').replace(/:\s*$/, '');
    const label = (
      <div className="item-label">
        <label htmlFor={keyPath}>{title}</label>
        {configSchema.note ? <small>{configSchema.note}</small> : null}
      </div>
    );

    if (configSchema.enum) {
      const options = _.zip(configSchema.enum, configSchema.enumLabels);
      // Schemas added at runtime (e.g. the sending account) have no stored default.
      const value = config.get(keyPath) ?? configSchema.default;
      // Two choices read better side by side, like Day / Week / Month in the calendar.
      if (options.length === 2) {
        return (
          <div className="item">
            {label}
            <div className="segmented" role="radiogroup" id={keyPath} aria-label={title}>
              {options.map(([optionValue, optionLabel]) => (
                <button
                  type="button"
                  key={optionValue}
                  role="radio"
                  aria-checked={value === optionValue}
                  onClick={() => config.set(keyPath, optionValue)}
                >
                  {optionLabel}
                </button>
              ))}
            </div>
          </div>
        );
      }
      return (
        <div className="item">
          {label}
          <NidoSelect
            id={keyPath}
            label={title}
            value={value}
            options={options.map(([optionValue, optionLabel]) => ({
              value: optionValue,
              label: optionLabel,
            }))}
            onChange={(v) => config.set(keyPath, v)}
          />
        </div>
      );
    } else if (configSchema.type === 'boolean') {
      return (
        <div className="item">
          {label}
          <input
            id={keyPath}
            type="checkbox"
            onChange={this._onChangeChecked}
            checked={!!config.get(keyPath)}
          />
        </div>
      );
    }
    return <span />;
  }
}

export default ConfigSchemaItem;
