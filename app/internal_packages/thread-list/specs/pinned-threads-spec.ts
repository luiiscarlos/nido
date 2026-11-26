import { DatabaseStore, UndoRedoStore } from 'mailspring-exports';
import { PINNED_KEY, pinOrUnpin, pinnedIds, togglePinned, unpin } from '../lib/pinned-threads';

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

  it('names the thread let go by a fourth pin, and Undo restores the pins', () => {
    ['a', 'b', 'c'].forEach(togglePinned);
    spyOn(DatabaseStore, 'find').andReturn(Promise.resolve({ subject: 'Factura de octubre' }));
    waitsForPromise(() => pinOrUnpin('d'));
    runs(() => {
      const block = UndoRedoStore.getMostRecent();
      expect(block.description).toContain('Factura de octubre');
      expect(pinnedIds()).toEqual(['b', 'c', 'd']);
      block.undo();
      expect(pinnedIds()).toEqual(['a', 'b', 'c']);
    });
  });
});
