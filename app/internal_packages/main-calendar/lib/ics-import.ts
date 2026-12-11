import fs from 'fs';
import {
  Actions,
  Calendar,
  CalendarUtils,
  DatabaseStore,
  Event,
  SyncbackEventTask,
  localized,
} from 'mailspring-exports';

const ICAL: typeof import('ical.js').default = require('ical.js');

/**
 * Split an iCalendar file into one VCALENDAR per event, the shape the sync engine stores.
 * A recurring event keeps its exceptions (same UID) with the series first, since
 * parseICSString reads the first VEVENT. Each event keeps its UID, which is how a second
 * import recognises it (see importICSFile); one without a UID gets a fresh one. Attendees
 * and organizer are dropped so the server sends no invitations.
 */
export function splitICS(text: string): string[] {
  const root = new ICAL.Component(ICAL.parse(text));
  const zones = root.getAllSubcomponents('vtimezone');

  const groups = new Map<string, any[]>();
  root.getAllSubcomponents('vevent').forEach((vevent) => {
    if (!vevent.hasProperty('dtstart')) return;
    const uid = String(vevent.getFirstPropertyValue('uid') || crypto.randomUUID());
    groups.set(uid, [...(groups.get(uid) || []), vevent]);
  });

  return [...groups].map(([uid, vevents]) => {
    const cal = new ICAL.Component('vcalendar');
    cal.addPropertyWithValue('version', '2.0');
    cal.addPropertyWithValue('prodid', '-//Nido//Calendar Import//EN');
    zones.forEach((zone) => cal.addSubcomponent(new ICAL.Component(zone.toJSON())));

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

// Events already in the destination calendar (same UID) are skipped, so importing a file
// twice keeps the first copy.
export async function importICSFile(filePath: string, calendar: Calendar) {
  let icsStrings: string[];
  try {
    icsStrings = splitICS(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    console.error('ICS import: could not read file', err);
    showResult(localized('Import Failed'), localized('The file is not a valid calendar (.ics).'));
    return;
  }

  const events: Event[] = [];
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
      events.push(event);
    } catch (err) {
      console.warn('ICS import: skipped an event', err);
    }
  }
  const unreadable = icsStrings.length - events.length;

  const existing = events.length
    ? await DatabaseStore.findAll<Event>(Event).where([
        Event.attributes.calendarId.equal(calendar.id),
        Event.attributes.icsuid.in(events.map((e) => e.icsuid)),
      ])
    : [];
  const existingUids = new Set(existing.map((e) => e.icsuid));
  const fresh = events.filter((e) => !existingUids.has(e.icsuid));

  for (const event of fresh) {
    Actions.queueTask(
      SyncbackEventTask.forCreating({
        event,
        calendarId: calendar.id,
        accountId: calendar.accountId,
      })
    );
  }

  const notes = [
    existingUids.size ? localized('%@ were already in the calendar.', existingUids.size) : '',
    unreadable ? localized('%@ could not be read.', unreadable) : '',
  ].filter(Boolean);
  if (fresh.length === 0) {
    showResult(
      localized('Nothing to Import'),
      [localized('No new events were found in the file.'), ...notes].join(' ')
    );
    return;
  }
  showResult(
    localized('Events Imported'),
    [localized('%@ events imported into %@.', fresh.length, calendar.name), ...notes].join(' ')
  );
}
