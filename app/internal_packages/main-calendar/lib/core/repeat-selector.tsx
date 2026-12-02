import { Repeat } from 'lucide-react';
import React from 'react';
import { NidoSelect } from 'mailspring-component-kit';
import { localized } from 'mailspring-exports';
import { EventPropertyRow } from './event-property-row';

export type RepeatOption = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';

interface RepeatSelectorProps {
  value: RepeatOption;
  onChange: (value: RepeatOption) => void;
}

const REPEAT_OPTIONS: { value: RepeatOption; label: string }[] = [
  { value: 'none', label: localized('None') },
  { value: 'daily', label: localized('Every Day') },
  { value: 'weekly', label: localized('Every Week') },
  { value: 'monthly', label: localized('Every Month') },
  { value: 'yearly', label: localized('Every Year') },
];

export const RepeatSelector: React.FC<RepeatSelectorProps> = ({ value, onChange }) => {
  return (
    <EventPropertyRow label={localized('repeat:')} icon={<Repeat size={16} strokeWidth={1.6} />}>
      <NidoSelect
        className="repeat-select"
        label={localized('repeat:').replace(/:$/, '')}
        value={value}
        options={REPEAT_OPTIONS}
        onChange={(v: RepeatOption) => onChange(v)}
      />
    </EventPropertyRow>
  );
};
