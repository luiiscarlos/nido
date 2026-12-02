import React from 'react';
import { NidoSelect } from 'mailspring-component-kit';
import { Calendar, Account } from 'mailspring-exports';
import { calcColor, getEditableCalendars } from './calendar-helpers';

interface CalendarSelectorProps {
  calendars: Calendar[];
  accounts: Account[];
  disabledCalendars: string[];
  selectedCalendarId: string;
  onChange: (calendarId: string, accountId: string) => void;
}

export function CalendarSelector({
  calendars,
  accounts,
  disabledCalendars,
  selectedCalendarId,
  onChange,
}: CalendarSelectorProps) {
  const editableCalendars = getEditableCalendars(calendars, disabledCalendars);

  // Group by account
  const calsByAccountId: Record<string, Calendar[]> = {};
  for (const cal of editableCalendars) {
    calsByAccountId[cal.accountId] = calsByAccountId[cal.accountId] || [];
    calsByAccountId[cal.accountId].push(cal);
  }

  const selectedColor = calcColor(selectedCalendarId);

  const handleChange = (calendarId: string) => {
    const calendar = calendars.find((c) => c.id === calendarId);
    if (calendar) {
      onChange(calendar.id, calendar.accountId);
    }
  };

  return (
    <div className="calendar-selector">
      <div className="calendar-selector-dot" style={{ backgroundColor: selectedColor }} />
      <NidoSelect
        value={selectedCalendarId}
        options={Object.keys(calsByAccountId).flatMap((accountId) => {
          const account = accounts.find((a) => a.id === accountId);
          return [
            { label: account ? account.label : accountId, heading: true },
            ...calsByAccountId[accountId].map((cal) => ({ value: cal.id, label: cal.name })),
          ];
        })}
        onChange={handleChange}
      />
    </div>
  );
}
CalendarSelector.displayName = 'CalendarSelector';
