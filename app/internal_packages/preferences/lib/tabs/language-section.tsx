import React from 'react';
import { NidoSelect } from 'mailspring-component-kit';
import { localized, getAvailableLanguages } from 'mailspring-exports';

const LanguageSection = ({ config }: { config?: any; configSchema?: any }) => {
  const { automatic, current, verified, experimental } = getAvailableLanguages();

  const configValue = config.get('core.intl.language');
  const relaunchRequiredToSet = configValue && current.key !== configValue;
  const relaunchRequiredToUnset = !configValue && current.key !== automatic.key;
  const relaunchRequired = relaunchRequiredToSet || relaunchRequiredToUnset;

  return (
    <section>
      <div className="item">
        <div className="item-label">
          <label htmlFor="interface-language">{localized('Interface Language')}</label>
        </div>
        <NidoSelect
          id="interface-language"
          label={localized('Interface Language')}
          value={configValue || ''}
          options={[
            { value: '', label: `${localized('Automatic')} (${automatic.name})` },
            { label: localized('Contributed:').replace(/:$/, ''), heading: true },
            ...verified.map(({ key, name }) => ({ value: key, label: name })),
            { label: localized('Experimental:').replace(/:$/, ''), heading: true },
            ...experimental.map(({ key, name }) => ({ value: key, label: name })),
          ]}
          onChange={(v) => config.set('core.intl.language', v)}
        />
        {relaunchRequired && (
          <button
            type="button"
            className="btn"
            onClick={() => {
              console.log('lang section relaunch');
              require('@electron/remote').app.relaunch();
              require('@electron/remote').app.quit();
            }}
          >
            {localized('Relaunch')}
          </button>
        )}
      </div>
    </section>
  );
};

export default LanguageSection;
