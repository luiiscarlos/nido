import { joinICS } from '../internal_packages/main-calendar/lib/ics-export';

const event = (uid: string, extra: string[] = []) =>
  [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'BEGIN:VTIMEZONE',
    'TZID:Europe/Madrid',
    'BEGIN:STANDARD',
    'DTSTART:19701025T030000',
    'TZOFFSETFROM:+0200',
    'TZOFFSETTO:+0100',
    'END:STANDARD',
    'END:VTIMEZONE',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    ...extra,
    'DTSTART;TZID=Europe/Madrid:20261201T100000',
    'DTEND;TZID=Europe/Madrid:20261201T110000',
    'SUMMARY:Test',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

describe('joinICS', () => {
  it('writes each time zone and each event once into one calendar', () => {
    const out = joinICS([
      event('a'),
      event('b', ['RRULE:FREQ=WEEKLY;COUNT=3']),
      event('b', ['RRULE:FREQ=WEEKLY;COUNT=3']),
      event('b', ['RECURRENCE-ID;TZID=Europe/Madrid:20261208T100000']),
    ]);
    expect(out.match(/BEGIN:VCALENDAR/g).length).toBe(1);
    expect(out.match(/BEGIN:VTIMEZONE/g).length).toBe(1);
    expect(out.match(/BEGIN:VEVENT/g).length).toBe(3);
    expect(out).toContain('RRULE:FREQ=WEEKLY;COUNT=3');
  });
});
