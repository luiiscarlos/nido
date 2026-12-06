import React, { CSSProperties } from 'react';

import { localized, Utils, ComponentRegistry, WorkspaceStore } from 'mailspring-exports';
import { InjectedComponentSet } from './components/injected-component-set';
import { ResizableRegion } from './components/resizable-region';
import { Flexbox } from './components/flexbox';
import { SheetDeclaration } from './flux/stores/workspace-store';
import { SheetDepthContext } from './sheet-context';
import { ColumnToolbar } from './sheet-toolbar';

const FLEX = 10000;
// Nido: the mail views draw one band holding every column's controls instead of a row per
// column, so Compose and the list's controls sit with the reader's actions.
const BAND_SHEETS = ['Threads', 'Drafts', 'Thread'];
// The mockup's widths (188, 378 and 347 px) as fractions of its 1280 px window.
const NIDO_COLUMN_WIDTHS: Record<string, number> = {
  RootSidebar: 0.147,
  ThreadList: 0.295,
  ContactsList: 0.271,
};

// The drafts list is the mail list for drafts: both keep one shared width.
const widthKey = (id: string) => (id === 'DraftList' ? 'ThreadList' : id);

const COLUMN_META: Record<string, { role: string; label: () => string }> = {
  RootSidebar: { role: 'complementary', label: () => localized('Account sidebar') },
  ThreadList: { role: 'region', label: () => localized('Thread list') },
  MessageList: { role: 'region', label: () => localized('Messages') },
  MessageListSidebar: { role: 'complementary', label: () => localized('Contact panel') },
};

interface SheetLocation {
  id: string;
}

interface SheetProps {
  data: SheetDeclaration;
  depth: number;
  onColumnSizeChanged?: (sheet: Sheet) => void;
}

interface SheetColumn {
  maxWidth: number;
  minWidth: number;
  handle: any;
  location: SheetLocation;
  width: number;
}

interface SheetState {
  mode: string;
  columns: SheetColumn[];
}

export default class Sheet extends React.Component<SheetProps, SheetState> {
  static displayName = 'Sheet';

  static defaultProps = {
    onColumnSizeChanged: () => {},
  };

  private unlisteners = [];

  constructor(props) {
    super(props);
    this.state = this._buildState();
  }

  componentDidMount() {
    this.unlisteners = [
      ComponentRegistry.listen(() => this.setState(this._buildState())),
      WorkspaceStore.listen(() => this.setState(this._buildState())),
    ];
    window.addEventListener('resize', this._onWindowResize);
  }

  // Not Utils.isEqualReact: it ignores `id` keys, and SheetDeclarations differ from each
  // other almost entirely by ids. Drafts and Activity are structurally identical apart from
  // ids, so isEqualReact treats switching between them as a no-op and the root sheet keeps
  // rendering the previous sheet's columns.
  shouldComponentUpdate(nextProps: SheetProps, nextState: SheetState) {
    return (
      !Utils.isEqual(nextProps, this.props, { functionsAreEqual: true }) ||
      !Utils.isEqual(nextState, this.state)
    );
  }

  componentDidUpdate(prevProps: SheetProps) {
    if (prevProps.data !== this.props.data || prevProps.depth !== this.props.depth) {
      this.setState(this._buildState());
    }
    this.props.onColumnSizeChanged(this);
    const minWidth = this.state.columns.reduce((sum, col) => sum + col.minWidth, 0);
    AppEnv.setMinimumWidth(minWidth);
  }

  componentWillUnmount() {
    this.unlisteners.forEach((u) => u());
    this.unlisteners = [];
    window.removeEventListener('resize', this._onWindowResize);
  }

  _onWindowResize = () => this.setState(this._buildState());

  _bandLocations() {
    const { data } = this.props;
    if (!BAND_SHEETS.includes(data.id)) return null;
    // At runtime every location's Toolbar has an id; SheetLocations' typing leaves it out.
    const Location = WorkspaceStore.Location as unknown as Record<
      string,
      { id: string; Toolbar: { id: string } }
    >;
    const locations = [...(data.columns[this.state.mode] || [])];
    // Compose lives in the sidebar's toolbar; the band keeps it while the sidebar is hidden
    // and in the one-panel reader, which has no sidebar.
    if (!locations.includes(Location.RootSidebar)) locations.unshift(Location.RootSidebar);
    // The stacked layout draws the reader inside the list column, not as a column.
    if (this.state.mode === 'splitVertical') locations.push(Location.MessageList);
    return locations;
  }

  // The band sits on the reader's column, so the sidebar and the list reach the top. The
  // stacked layout draws the reader inside the list column; without a reader, the last column.
  _bandHost(locations) {
    const { MessageList, ThreadList } = WorkspaceStore.Location;
    if (locations.includes(MessageList)) return MessageList;
    if (this.state.mode === 'splitVertical') return ThreadList;
    return locations[locations.length - 1];
  }

  // Nido: outside the mail views each column carries its own row of controls.
  _columnContent(location, idx: number) {
    const band = this._bandLocations();
    const visible = this.state.columns.map((c) => c.location);
    return (
      <Flexbox direction="column" style={{ height: '100%' }}>
        {band ? (
          location === this._bandHost(visible) && (
            <ColumnToolbar
              data={this.props.data}
              depth={this.props.depth}
              locations={band}
              first
              last
              band
            />
          )
        ) : (
          <ColumnToolbar
            data={this.props.data}
            depth={this.props.depth}
            locations={[location]}
            first={idx === 0}
            last={idx === this.state.columns.length - 1}
          />
        )}
        <InjectedComponentSet
          direction="column"
          style={{ flex: 1, minHeight: 0 }}
          matching={{ location: location, mode: this.state.mode }}
        />
      </Flexbox>
    );
  }

  _columnFlexboxElements() {
    return this.state.columns.map((column, idx) => {
      const { maxWidth, minWidth, handle, location, width } = column;
      const meta = COLUMN_META[location.id];
      const ariaRole = meta ? meta.role : undefined;
      const ariaLabel = meta ? meta.label() : undefined;

      if (minWidth !== maxWidth && maxWidth < FLEX) {
        return (
          <ResizableRegion
            // By location, not position: hiding a column must not hand its DOM node (and any
            // inline styles on it) to the column that slides into its place.
            key={location.id}
            name={`${this.props.data.id}:${idx}`}
            className={`column-${location.id}`}
            style={{ height: '100%' }}
            data-column={idx}
            role={ariaRole}
            aria-label={ariaLabel}
            onResize={(w) => this._onColumnResize(column, w)}
            initialWidth={width}
            minWidth={minWidth}
            maxWidth={maxWidth}
            handle={handle}
          >
            {this._columnContent(location, idx)}
          </ResizableRegion>
        );
      }

      const style: CSSProperties = {
        height: '100%',
        minWidth: minWidth,
        overflow: 'hidden',
      };
      if (maxWidth < FLEX) {
        style.width = maxWidth;
      } else {
        style.flex = 1;
      }
      return (
        <div
          key={location.id}
          className={`column-${location.id}`}
          data-column={idx}
          style={style}
          role={ariaRole}
          aria-label={ariaLabel}
        >
          {this._columnContent(location, idx)}
        </div>
      );
    });
  }

  _onColumnResize = (column: SheetColumn, width: number) => {
    // Stored as a fraction of the window so the column keeps its share when the window grows.
    AppEnv.storeColumnWidth({ id: widthKey(column.location.id), width: width / window.innerWidth });
    this.props.onColumnSizeChanged(this);
  };

  _buildState(props: SheetProps = this.props) {
    const state = {
      mode: WorkspaceStore.layoutMode(),
      columns: [],
    };

    let widest = -1;
    let widestWidth = -1;

    const data = props.data;

    if (data && data.columns[state.mode]) {
      data.columns[state.mode].forEach((location) => {
        if (WorkspaceStore.isLocationHidden(location)) {
          return;
        }
        const entries = ComponentRegistry.findComponentsMatching({
          location: location,
          mode: state.mode,
        });

        const maxWidth = entries.reduce((m, { containerStyles }) => {
          if (
            containerStyles &&
            containerStyles.maxWidth !== undefined &&
            containerStyles.maxWidth < m
          ) {
            return containerStyles.maxWidth;
          }
          return m;
        }, 10000);

        const minWidth = entries.reduce((m, { containerStyles }) => {
          if (
            containerStyles &&
            containerStyles.minWidth !== undefined &&
            containerStyles.minWidth > m
          ) {
            return containerStyles.minWidth;
          }
          return m;
        }, 0);

        // Nido: widths are fractions of the window, the mockup's until the user resizes a
        // column; values over 1 are pixels saved before that.
        const share =
          AppEnv.getColumnWidth(widthKey(location.id)) ?? NIDO_COLUMN_WIDTHS[widthKey(location.id)];
        const width =
          share == null ? undefined : share > 1 ? share : Math.round(share * window.innerWidth);
        const col = { maxWidth, minWidth, location, width };
        state.columns.push(col);

        if (maxWidth > widestWidth) {
          widestWidth = maxWidth;
          // Index into the visible columns: hidden locations are skipped above.
          widest = state.columns.length - 1;
        }
      });
    }

    if (state.columns.length > 0) {
      // Once we've accumulated all the React components for the columns,
      // ensure that at least one column has a huge max-width so that the columns
      // expand to fill the window. This may make items in the column unhappy, but
      // we pick the column with the highest max-width so the effect is minimal.
      state.columns[widest].maxWidth = FLEX;

      // Assign flexible edges based on whether items are to the left or right
      // of the flexible column (which has no edges)
      for (let i = 0; i < widest; i++) {
        state.columns[i].handle = ResizableRegion.Handle.Right;
      }
      for (let i = widest; i < state.columns.length; i++) {
        state.columns[i].handle = ResizableRegion.Handle.Left;
      }
    }
    return state;
  }

  render() {
    const style: CSSProperties = {
      position: 'absolute',
      width: '100%',
      height: '100%',
      zIndex: 1,
    };

    // Note - setting the z-index of the sheet is important, even though it's
    // always 1. Assigning a z-index creates a "stacking context" in the browser,
    // so z-indexes inside the sheet are relative to each other, but something in
    // one sheet cannot be on top of something in another sheet.
    // http://philipwalton.com/articles/what-no-one-told-you-about-z-index/
    return (
      <SheetDepthContext.Provider value={this.props.depth}>
        <div
          data-role="Sheet"
          style={style}
          className={`sheet mode-${this.state.mode}`}
          data-id={this.props.data.id}
        >
          <Flexbox direction="row" style={{ overflow: 'hidden' }}>
            {this._columnFlexboxElements()}
          </Flexbox>
        </div>
      </SheetDepthContext.Provider>
    );
  }
}
