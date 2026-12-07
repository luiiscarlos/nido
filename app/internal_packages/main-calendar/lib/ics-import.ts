import fs from 'fs';
import {
  Actions,
  Calendar,
  CalendarUtils,
  Event,
  SyncbackEventTask,
  localized,
} from 'mailspring-exports';

const ICAL: typeof import('ical.js').default = require('ical.js');

/**
 * Split an iCalendar file into one VCALENDAR per event, the shape the sync engine stores.
 * A recurring event keeps its exceptions (same UID) with the series first, since
 * parseICSString reads the first VEVENT. Each event gets a fresh UID so importing a file
 * twice, or one exported from the same server, doesn't collide with existing events, and
 * loses its attendees and organizer so the server sends no invitations.
 */
export function splitICS(text: string): string[] {
  const root = new ICAL.Component(ICAL.parse(text));
  const zones = root.getAllSubcomponents('vtimezone');

  const groups = new Map<string, any[]>();
  root.getAllSubcomponents('vevent').forEach((vevent, idx) => {
    if (!vevent.hasProperty('dtstart')) return;
    const uid = vevent.getFirstPropertyValue('uid') || `no-uid-${idx}`;
    groups.set(uid, [...(groups.get(uid) || []), vevent]);
  });

  return [...groups.values()].map((vevents) => {
    const cal = new ICAL.Component('vcalendar');
    cal.addPropertyWithValue('version', '2.0');
    cal.addPropertyWithValue('prodid', '-//Nido//Calendar Import//EN');
    zones.forEach((zone) => cal.addSubcomponent(new ICAL.Component(zone.toJSON())));

    const uid = crypto.randomUUID();
    const isException = (v: any) => (v.hasProperty('recurrence-id') ? 1 : 0);
    [...vevents]
      .sort((a, b) => isException(a) - isException(b))
      .forEach((vevent) => {
        const copy = new ICAL.Component(vevent.toJSON());
        copy.updatePropertyWithValue('uid', uid);
        copy.removeAllProperties('attendee');
        copy.removeAllProperties('organizer');
        cal.addSubcomponent(copy);
      });
    return cal.toString();
  });
}

function showResult(title: string, message: string) {
  require('mailspring-component-kit').showNidoDialog({
    type: 'info',
    title,
    message,
    buttons: [localized('OK')],
  });
}

export function importICSFile(filePath: string, calendar: Calendar) {
  let icsStrings: string[];
  try {
    icsStrings = splitICS(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    console.error('ICS import: could not read file', err);
    showResult(localized('Import Failed'), localized('The file is not a valid calendar (.ics).'));
    return;
  }

  let imported = 0;
  for (const ics of icsStrings) {
    try {
      const { event: parsed } = CalendarUtils.parseICSString(ics);
      const start = parsed.startDate.toJSDate().getTime();
      const end = (parsed.endDate || parsed.startDate).toJSDate().getTime();
      const event = new Event({
        calendarId: calendar.id,
        accountId: calendar.accountId,
        ics,
        icsuid: parsed.uid,
        recurrenceStart: Math.floor(start / 1000),
        recurrenceEnd: Math.floor(end / 1000),
      });
      event.title = parsed.summary;
      Actions.queueTask(
        SyncbackEventTask.forCreating({
          event,
          calendarId: calendar.id,
          accountId: calendar.accountId,
        })
      );
      imported++;
    } catch (err) {
      console.warn('ICS import: skipped an event', err);
    }
  }

  if (imported === 0) {
    showResult(localized('Nothing to Import'), localized('No events were found in the file.'));
    return;
  }
  const skipped = icsStrings.length - imported;
  showResult(
    localized('Events Imported'),
    localized('%@ events imported into %@.', imported, calendar.name) +
      (skipped ? ' ' + localized('%@ could not be read.', skipped) : '')
  );
}
