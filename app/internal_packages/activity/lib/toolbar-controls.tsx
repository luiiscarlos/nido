import React from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { localized } from 'mailspring-exports';
import { NidoMenu } from 'mailspring-component-kit';

// The search pill of Contacts and Calendar.
export function ToolbarSearch({
  value,
  placeholder,
  onChange,
}: {
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="toolbar-search">
      <Search size={15} strokeWidth={1.6} aria-hidden="true" />
      <input
        type="search"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

// «Export ⌄»: the look of NidoSelect, opening a menu of formats.
export function ExportMenu({ disabled, onCsv }: { disabled: boolean; onCsv: () => void }) {
  return (
    <button
      type="button"
      className="nido-select"
      aria-haspopup="menu"
      disabled={disabled}
      onClick={() => NidoMenu.buildFromTemplate([{ label: 'CSV', click: onCsv }]).popup()}
    >
      <span>{localized('Export')}</span>
      <ChevronDown size={12} strokeWidth={1.6} aria-hidden="true" />
    </button>
  );
}
