import fs from 'fs';
import { Calendar, DatabaseStore, Event, localized } from 'mailspring-exports';

const ICAL: typeof import('ical.js').default = require('ical.js');

/**
 * Join the stored events (one VCALENDAR each) into a single file. A recurring series goes out
 * whole with its rule. Time zones are written once per TZID and VEVENTs once per
 * UID + RECURRENCE-ID, since a series' exceptions can be stored both in the master and alone.
 */
export function joinICS(icsStrings: string[]): string {
  const out = new ICAL.Component('vcalendar');
  out.addPropertyWithValue('version', '2.0');
  out.addPropertyWithValue('prodid', '-//Nido//Calendar Export//EN');
  const zones = new Set<string>();
  const events = new Set<string>();

  for (const ics of icsStrings) {
    const root = new ICAL.Component(ICAL.parse(ics));
    root.getAllSubcomponents('vtimezone').forEach((zone) => {
      const id = String(zone.getFirstPropertyValue('tzid'));
      if (zones.has(id)) return;
      zones.add(id);
      out.addSubcomponent(new ICAL.Component(zone.toJSON()));
    });
    root.getAllSubcomponents('vevent').forEach((vevent) => {
      const key = `${vevent.getFirstPropertyValue('uid')}|${
        vevent.getFirstPropertyValue('recurrence-id') || ''
      }`;
      if (events.has(key)) return;
      events.add(key);
      out.addSubcomponent(new ICAL.Component(vevent.toJSON()));
    });
  }
  return out.toString();
}

// Events of the calendar that overlap [from, to], as the calendar views query them.
export async function exportICSFile(calendar: Calendar, from: Date, to: Date, filePath: string) {
  const startUnix = Math.floor(from.getTime() / 1000);
  const endUnix = Math.floor(to.getTime() / 1000);
  const events = await DatabaseStore.findAll<Event>(Event).where([
    Event.attributes.calendarId.equal(calendar.id),
    Event.attributes.recurrenceStart.lte(endUnix),
    Event.attributes.recurrenceEnd.gte(startUnix),
  ]);

  const { showNidoDialog } = require('mailspring-component-kit');
  try {
    fs.writeFileSync(filePath, joinICS(events.map((e) => e.ics).filter(Boolean)), 'utf8');
  } catch (err) {
    console.error('ICS export: could not write file', err);
    showNidoDialog({
      type: 'info',
      title: localized('Export Failed'),
      message: err.message,
      buttons: [localized('OK')],
    });
    return;
  }
  showNidoDialog({
    type: 'info',
    title: localized('Events Exported'),
    message: localized('%@ events exported from %@.', events.length, calendar.name),
    buttons: [localized('OK')],
  });
}
