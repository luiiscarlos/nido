import React from 'react';
import { ChevronDown } from 'lucide-react';
import { localized } from 'mailspring-exports';
import { NidoMenu } from './nido-menu';

// Nido: a dropdown in the app's language, in place of the native <select>: a text button like
// the mail list's «Date ⌄» that opens the app menu (NidoMenu) with a tick on the value.
// Long lists get the menu's search field.
export interface NidoSelectOption<T> {
  value?: T;
  label: string;
  // Not a choice: names the group of options below it.
  heading?: boolean;
  // Not a choice: a line between groups of options.
  separator?: boolean;
}

interface NidoSelectProps<T> {
  value: T;
  options: NidoSelectOption<T>[];
  onChange: (value: T) => void;
  id?: string;
  label?: string;
  className?: string;
  disabled?: boolean;
}

const SEARCH_FROM = 12;

export function NidoSelect<T>({
  value,
  options,
  onChange,
  id,
  label,
  className,
  disabled,
}: NidoSelectProps<T>) {
  const choices = options.filter((o) => !o.heading && !o.separator);
  const current = choices.find((o) => o.value === value);
  const open = () => {
    const template = options.map((o) =>
      o.separator
        ? { type: 'separator' as const }
        : o.heading
          ? { label: o.label, heading: true }
          : {
              label: o.label,
              type: 'radio' as const,
              checked: o.value === value,
              click: () => onChange(o.value),
            }
    );
    NidoMenu.buildFromTemplate(template).popup(
      choices.length > SEARCH_FROM
        ? { search: { placeholder: localized('Search') }, maxHeight: 360 }
        : {}
    );
  };
  return (
    <button
      type="button"
      id={id}
      className={`nido-select${className ? ` ${className}` : ''}`}
      aria-haspopup="menu"
      aria-label={label ? `${label}: ${current?.label || ''}` : undefined}
      title={current?.label}
      disabled={disabled}
      onClick={open}
    >
      <span>{current?.label || ''}</span>
      <ChevronDown size={12} strokeWidth={1.6} aria-hidden="true" />
    </button>
  );
}
