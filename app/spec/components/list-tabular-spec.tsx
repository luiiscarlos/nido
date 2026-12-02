import { ListTabular } from '../../src/components/list-tabular';

describe('ListTabular', function listTabularSpec() {
  describe('getRange', () => {
    const rangeAt = (scrollTop: number, headerHeight?: number) => {
      // getRange only reads the scroll position, the header and the item height.
      const list = Object.create(ListTabular.prototype) as ListTabular;
      Object.assign(list, { props: { itemHeight: 50 }, state: { count: 1000 } });
      list._scrollRegion = { scrollTop } as any;
      list._headerEl = headerHeight === undefined ? null : ({ offsetHeight: headerHeight } as any);
      return list.getRange();
    };

    it('starts the rows after a header that scrolls with them', () => {
      expect(rangeAt(300).start).toBe(4);
      expect(rangeAt(300, 100).start).toBe(2);
    });

    it('starts at the first row while the header is still in view', () => {
      expect(rangeAt(60, 200).start).toBe(0);
    });
  });
});
