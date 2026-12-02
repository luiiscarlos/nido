import React from 'react';
import { localized } from 'mailspring-exports';
import ConfigSchemaItem from './config-schema-item';
import WorkspaceSection from './workspace-section';
import LanguageSection from './language-section';
import { ConfigLike, ConfigSchemaLike } from '../types';

// Nido: General keeps what applies to the whole app; Reading, Sending, Notifications and
// Local Data (Advanced) have their own pages in preferences-sections.tsx.
const PreferencesGeneral = (props: { config: ConfigLike; configSchema: ConfigSchemaLike }) => (
  <div className="container-general">
    <WorkspaceSection config={props.config} configSchema={props.configSchema} />
    <LanguageSection config={props.config} configSchema={props.configSchema} />
    <ConfigSchemaItem
      configSchema={props.configSchema.properties.attachments}
      keyName={localized('Attachments')}
      keyPath="core.attachments"
      config={props.config}
    />
  </div>
);

PreferencesGeneral.displayName = 'PreferencesGeneral';

export default PreferencesGeneral;
