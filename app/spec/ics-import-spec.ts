import { splitICS } from '../internal_packages/main-calendar/lib/ics-import';

const FILE = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'METHOD:REQUEST',
  'BEGIN:VEVENT',
  'UID:series@example.com',
  'DTSTART:20261201T100000Z',
  'DTEND:20261201T110000Z',
  'RRULE:FREQ=WEEKLY;COUNT=3',
  'SUMMARY:Weekly',
  'ORGANIZER:mailto:boss@example.com',
  'ATTENDEE:mailto:someone@example.com',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:series@example.com',
  'RECURRENCE-ID:20261208T100000Z',
  'DTSTART:20261208T120000Z',
  'DTEND:20261208T130000Z',
  'SUMMARY:Weekly (moved)',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:single@example.com',
  'DTSTART;VALUE=DATE:20261224',
  'SUMMARY:Holiday',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:broken@example.com',
  'SUMMARY:No start',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

describe('splitICS', () => {
  const out = splitICS(FILE);

  it('makes one calendar per UID and skips events without a start', () => {
    expect(out.length).toBe(2);
  });

  it('keeps a series with its exceptions, series first, under its original UID', () => {
    const series = out[0];
    expect(series.match(/^UID:.*$/gm)).toEqual([
      'UID:series@example.com',
      'UID:series@example.com',
    ]);
    expect(series.indexOf('RRULE')).toBeLessThan(series.indexOf('RECURRENCE-ID'));
  });

  it('gives an event without a UID a fresh one', () => {
    const [ics] = splitICS(
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'BEGIN:VEVENT',
        'DTSTART:20261201T100000Z',
        'END:VEVENT',
        'END:VCALENDAR',
      ].join('\r\n')
    );
    expect(ics).toMatch(/^UID:.+$/m);
  });

  it('drops attendees, organizer and the METHOD', () => {
    expect(out[0]).not.toMatch(/ATTENDEE|ORGANIZER|METHOD/);
  });

  it('throws on text that is not iCalendar', () => {
    expect(() => splitICS('hello')).toThrow();
  });
});
