import React from 'react';
import Switch from '../../../../src/components/switch';
import { localized } from 'mailspring-exports';
import { EventPropertyRow } from './event-property-row';

interface AllDayToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
}

export const AllDayToggle: React.FC<AllDayToggleProps> = ({ checked, onChange }) => {
  return (
    <EventPropertyRow label={localized('all-day:')} icon={null}>
      <Switch
        checked={checked}
        onChange={() => onChange(!checked)}
        labelledBy="event-all-day-label"
      />
      {/* The visible name of the switch; clicking it toggles, as a <label> would. */}
      <span id="event-all-day-label" className="switch-label" onClick={() => onChange(!checked)}>
        {localized('All day')}
      </span>
    </EventPropertyRow>
  );
};
