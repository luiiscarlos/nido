import { localized } from 'mailspring-exports';

// Nido: what the settings search finds. Entries starting with `core.` are config schema keys:
// a section adds the titles of all its visible settings, a single key adds its own title, both
// already localized in config-schema.ts. Anything else is a label the page shows as written.
// Keep it in step with the pages when a setting is added, moved or renamed.
const PAGES: [string, string[]][] = [
  [
    'General',
    [
      'Use Nido as default mail client',
      'Launch on system start',
      'core.workspace.systemTray',
      'core.workspace.showImportant',
      'core.workspace.showUnreadForAllCategories',
      'core.workspace.use24HourClock',
      'Interface Language',
      'core.attachments',
    ],
  ],
  [
    'Accounts',
    [
      'Add Account',
      'Account Label',
      'Sender Name',
      'Automatic CC / BCC',
      'Aliases',
      'Account Color',
      'Re-authenticate...',
      'Rebuild Cache...',
    ],
  ],
  ['Reading', ['core.reading']],
  ['Sending', ['core.composing', 'core.sending', 'Reset Emails that Ignore Warnings']],
  ['Signatures', ['New Signature', 'Default for:']],
  ['Templates', ['New Template', 'Show Templates Folder...']],
  ['Mail Rules', ['Process entire inbox']],
  ['Folders', ['Default Container Folder (folder/subfolder)']],
  [
    'Appearance',
    [
      'Theme',
      'core.appearance.useSystemAccent',
      'Reading Pane',
      'core.appearance.senderIcons',
      'Scaling',
    ],
  ],
  ['Notifications', ['core.notifications', 'Tray icon for new messages']],
  ['Shortcuts', ['Restore Defaults']],
  ['MCP', ['Enable MCP Server']],
  [
    'Advanced',
    [
      'Reset Cache',
      'Reset Accounts and Settings',
      'Toggle Developer Tools',
      'Reload',
      'Run with Debug Flags',
      'Open Mailsync Logs',
      'Plugins',
      'Toggle Screenshot Mode',
      'Toggle Component Regions',
    ],
  ],
  ['About', ['Help', 'Getting Started Guide', 'Mailspring Community', 'License']],
];

export interface SettingHit {
  tabId: string;
  label: string;
}

const titlesFor = (entry: string): string[] => {
  if (!entry.startsWith('core.')) return [localized(entry)];
  const schema: any = AppEnv.config.getSchema(entry);
  if (!schema) return [];
  if (schema.type !== 'object') return schema.title ? [schema.title] : [];
  return Object.values(schema.properties || {})
    .filter((s: any) => s.title && !s.advanced)
    .map((s: any) => s.title);
};

// Case- and accent-insensitive, so «configuracion» finds «Configuración».
export const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

// Matches from the start of a word, so «read» finds «Reading» but not «unread».
export function matchesQuery(text: string, query: string) {
  const q = fold(query.trim()).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return !!q && new RegExp(`(^|[^\\p{L}\\p{N}])${q}`, 'u').test(fold(text));
}

export function searchSettings(query: string): SettingHit[] {
  const hits: SettingHit[] = [];
  for (const [tabId, entries] of PAGES) {
    for (const label of entries.flatMap(titlesFor)) {
      if (matchesQuery(label, query)) hits.push({ tabId, label: label.replace(/:$/, '') });
    }
  }
  return hits;
}
