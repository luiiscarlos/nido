import moment from 'moment';
import { shortSnoozeDate } from '../lib/snooze-popover';

describe('shortSnoozeDate', () => {
  const now = moment('2026-12-07T15:00:00');

  beforeEach(() => {
    spyOn(AppEnv.config, 'get').andReturn(false);
  });

  it('shows only the time for today', () => {
    expect(shortSnoozeDate(moment('2026-12-07T18:00:00'), now)).toBe('6:00 PM');
  });

  it('shows weekday and time within the week', () => {
    expect(shortSnoozeDate(moment('2026-12-08T09:00:00'), now)).toBe('Tue 9:00 AM');
    expect(shortSnoozeDate(moment('2026-12-13T09:00:00'), now)).toBe('Sun 9:00 AM');
  });

  it('shows month and day from a week on', () => {
    expect(shortSnoozeDate(moment('2026-12-14T09:00:00'), now)).toBe('Dec 14');
    expect(shortSnoozeDate(moment('2027-01-04T09:00:00'), now)).toBe('Jan 4');
  });
});
