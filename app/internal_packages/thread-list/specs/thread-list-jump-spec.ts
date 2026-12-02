import { dateGroups, placeGroups } from '../lib/thread-list-jump';

describe('thread-list-jump', () => {
  describe('dateGroups', () => {
    const names = (now: Date) => dateGroups(now).map((g) => g.name);

    it('drops ranges that would be empty', () => {
      // Monday 2 November 2026: the week starts today and last week started in October.
      const groups = names(new Date(2026, 10, 2, 15));
      expect(groups.slice(0, 3)).toEqual(['Today', 'Yesterday', 'Last week']);
      expect(groups).not.toContain('This week');
      expect(groups).not.toContain('This month');
    });

    it('keeps every boundary strictly decreasing', () => {
      const froms = dateGroups(new Date(2026, 10, 18, 9)).map((g) => g.from);
      expect(froms.pop()).toBe(null);
      froms.forEach((from, i) => i && expect(from < froms[i - 1]).toBe(true));
    });
  });

  describe('placeGroups', () => {
    // 10 threads: 2 today, none yesterday, 5 earlier this week, 3 older.
    const groups = [
      { name: 'Today', from: 3 },
      { name: 'Yesterday', from: 2 },
      { name: 'This week', from: 1 },
      { name: 'Older', from: null },
    ];
    const atLeast = [2, 2, 7, 0];

    it('places each group after the ones above it, newest first', () => {
      expect(placeGroups(groups, atLeast, 10, true)).toEqual([
        { name: 'Today', index: 0 },
        { name: 'This week', index: 2 },
        { name: 'Older', index: 7 },
      ]);
    });

    it('reverses the groups for the oldest first order', () => {
      expect(placeGroups(groups, atLeast, 10, false)).toEqual([
        { name: 'Older', index: 0 },
        { name: 'This week', index: 3 },
        { name: 'Today', index: 8 },
      ]);
    });
  });
});
