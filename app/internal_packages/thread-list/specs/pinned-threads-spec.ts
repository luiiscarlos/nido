import { PINNED_KEY, pinnedIds, togglePinned, unpin } from '../lib/pinned-threads';

describe('pinned threads', function pinnedThreadsSpec() {
  beforeEach(() => {
    AppEnv.config.set(PINNED_KEY, []);
  });

  it('keeps at most three and drops the one pinned longest', () => {
    ['a', 'b', 'c', 'd'].forEach(togglePinned);
    expect(pinnedIds()).toEqual(['b', 'c', 'd']);
  });

  it('unpins a thread that is pinned again', () => {
    togglePinned('a');
    togglePinned('b');
    togglePinned('a');
    expect(pinnedIds()).toEqual(['b']);
  });

  it('unpins only the given threads', () => {
    ['a', 'b', 'c'].forEach(togglePinned);
    unpin(['b', 'x']);
    expect(pinnedIds()).toEqual(['a', 'c']);
  });
});
