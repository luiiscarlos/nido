/* eslint react/prefer-stateless-function: 0 */
/* eslint global-require: 0 */
import React from 'react';

import { localized, isRTL, Actions, ComponentRegistry, WorkspaceStore } from 'mailspring-exports';
import { SheetDeclaration } from './flux/stores/workspace-store';
import { Flexbox } from './components/flexbox';
import { RetinaImg } from './components/retina-img';
import { RovingTabIndexToolbar } from './components/roving-tab-index-toolbar';
import { Disposable } from 'rx-core';
import { isWaylandSession } from './browser/is-wayland';
import { SheetDepthContext } from './sheet-context';

let Category = null;
let FocusedPerspectiveStore = null;

class ToolbarSpacer extends React.Component<{ order: number }> {
  static displayName = 'ToolbarSpacer';

  render() {
    return <div className="item-spacer" style={{ flex: 1, order: this.props.order || 0 }} />;
  }
}

class WindowTitle extends React.Component<Record<string, unknown>, { title: string }> {
  static displayName = 'WindowTitle';

  private disposable?: Disposable;

  constructor(props) {
    super(props);
    this.state = AppEnv.getLoadSettings();
  }

  componentDidMount() {
    this.disposable = AppEnv.onWindowPropsReceived(() => this.setState(AppEnv.getLoadSettings()));
  }

  componentWillUnmount() {
    if (this.disposable) {
      this.disposable.dispose();
    }
  }

  render() {
    return <div className="window-title">{this.state.title}</div>;
  }
}

class ToolbarBack extends React.Component<Record<string, unknown>, { categoryName: string }> {
  static displayName = 'ToolbarBack';

  // These stores are only required when this Toolbar is actually needed.
  // This is because loading these stores has database side effects.
  constructor(props) {
    super(props);
    Category = Category || require('./flux/models/category').Category;
    FocusedPerspectiveStore =
      FocusedPerspectiveStore || require('./flux/stores/focused-perspective-store').default;

    this.state = {
      categoryName: FocusedPerspectiveStore.current().name,
    };
  }

  _unsubscriber?: () => void;

  componentDidMount() {
    this._unsubscriber = FocusedPerspectiveStore.listen(() =>
      this.setState({ categoryName: FocusedPerspectiveStore.current().name })
    );
  }

  componentWillUnmount() {
    if (this._unsubscriber) {
      this._unsubscriber();
    }
  }

  _onClick = () => {
    Actions.popSheet();
  };

  render() {
    let title = localized('Back');
    if (this.state.categoryName === Category.AllMailName) {
      title = localized('All Mail');
    } else if (this.state.categoryName === 'INBOX') {
      title = localized('Inbox');
    } else {
      title = this.state.categoryName;
    }
    return (
      <div className="item-back" onClick={this._onClick} title={localized(`Return to %@`, title)}>
        <RetinaImg
          name="sheet-back.png"
          mode={RetinaImg.Mode.ContentIsMask}
          style={isRTL ? { transform: `scaleX(-1)` } : {}}
        />
        <div className="item-back-title">{title}</div>
      </div>
    );
  }
}

class ToolbarWindowControls extends React.Component<Record<string, unknown>, { alt: boolean }> {
  static displayName = 'ToolbarWindowControls';

  constructor(props) {
    super(props);
    this.state = { alt: AppEnv.keymaps.getIsAltKeyDown() };
  }

  componentDidMount() {
    if (process.platform === 'darwin') {
      document.addEventListener(AppEnv.keymaps.EVENT_ALT_KEY_STATE_CHANGE, this._onAlt);
    }
  }

  componentWillUnmount() {
    if (process.platform === 'darwin') {
      document.removeEventListener(AppEnv.keymaps.EVENT_ALT_KEY_STATE_CHANGE, this._onAlt);
    }
  }

  _onAlt = () => {
    this.setState({ alt: AppEnv.keymaps.getIsAltKeyDown() });
  };

  _onMaximize = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (process.platform === 'darwin' && !event.altKey) {
      AppEnv.setFullScreen(!AppEnv.isFullScreen());
    } else {
      AppEnv.maximize();
    }
  };

  render() {
    const enabled =
      process.platform === 'darwin' ||
      (process.platform === 'linux' &&
        AppEnv.config.get('core.workspace.menubarStyle') === 'hamburger');

    if (!enabled) {
      return <span />;
    }

    return (
      <RovingTabIndexToolbar
        label={localized('Window Controls')}
        className={`toolbar-window-controls alt-${this.state.alt}`}
      >
        <button
          tabIndex={-1}
          className="close"
          aria-label={localized('Close window')}
          onClick={() => AppEnv.close()}
        />
        <button
          tabIndex={-1}
          className="minimize"
          aria-label={localized('Minimize window')}
          onClick={() => AppEnv.minimize()}
        />
        <button
          tabIndex={-1}
          className="maximize"
          aria-label={localized('Maximize window')}
          onClick={this._onMaximize}
        />
      </RovingTabIndexToolbar>
    );
  }
}

class ToolbarMenuControl extends React.Component {
  static displayName = 'ToolbarMenuControl';

  _onOpenMenu = () => {
    const { applicationMenu } = require('@electron/remote').getGlobal('application');
    applicationMenu.menu.popup({});
  };

  render() {
    // On Wayland, the native menu bar does not render (Electron's ozone-wayland
    // backend bypasses GTK, and KDE Plasma's Global Menu may not be configured).
    // Show the hamburger menu button as a fallback so menus are always accessible.
    // Nido removes the app menu on Windows; its options live in Settings and the app rail.
    const enabled =
      process.platform === 'linux' &&
      (AppEnv.config.get('core.workspace.menubarStyle') === 'hamburger' || isWaylandSession());

    if (!enabled) {
      return <span />;
    }

    return (
      <div className="toolbar-menu-control">
        <button
          tabIndex={0}
          className="btn btn-toolbar"
          aria-label={localized('Application menu')}
          onClick={this._onOpenMenu}
        >
          <RetinaImg
            name="windows-menu-icon.png"
            mode={RetinaImg.Mode.ContentIsMask}
            aria-hidden="true"
          />
        </button>
      </div>
    );
  }
}

// macOS and other platforms do not flip the corner that the window controls
// appear in when displaying the UI RTL, but Chrome flips our whole UI. We need
// to intentionally undo the flip.
ComponentRegistry.register(ToolbarWindowControls, {
  location: isRTL
    ? WorkspaceStore.Sheet.Global.Toolbar.Right
    : WorkspaceStore.Sheet.Global.Toolbar.Left,
});

ComponentRegistry.register(ToolbarMenuControl, {
  location: isRTL
    ? WorkspaceStore.Sheet.Global.Toolbar.Left
    : WorkspaceStore.Sheet.Global.Toolbar.Right,
});

interface ToolbarProps {
  data: SheetDeclaration;
  depth: number;
}

const COLUMN_ARIA_LABELS: Record<string, string> = {
  RootSidebar: localized('Sidebar toolbar'),
  ThreadList: localized('Thread list toolbar'),
  MessageList: localized('Message toolbar'),
  MessageListSidebar: localized('Contact panel toolbar'),
  Band: localized('Mail toolbar'),
};

interface ColumnToolbarProps {
  data: SheetDeclaration;
  depth: number;
  locations: { id: string; Toolbar: { id: string } }[];
  first: boolean;
  last: boolean;
  band?: boolean;
}

// Nido: a row of controls. Most views give each column its own row at its top (a column
// without controls draws none); the mail views draw one band holding all their columns'
// controls (`band`, see sheet.tsx). Sheet-level Left items go to the first row, Right items to the
// last, and Back only to pushed sheets other than Preferences (the app rail reaches every
// view).
export class ColumnToolbar extends React.Component<ColumnToolbarProps> {
  static displayName = 'ColumnToolbar';

  unlisteners: Array<() => void> = [];

  // Entries are read at render time: the band's locations change with the layout mode, and
  // a store event can arrive before the new props do.
  componentDidMount() {
    const update = () => this.forceUpdate();
    this.unlisteners = [WorkspaceStore.listen(update), ComponentRegistry.listen(update)];
  }

  componentWillUnmount() {
    this.unlisteners.forEach((u) => u());
  }

  _entries() {
    const { data, depth, locations, first, last } = this.props;
    const mode = WorkspaceStore.layoutMode();
    const entries = locations.flatMap((location) =>
      ComponentRegistry.findComponentsMatching({ location: location.Toolbar, mode })
    );
    for (const loc of [WorkspaceStore.Sheet.Global, data]) {
      if (first)
        entries.push(
          ...ComponentRegistry.findComponentsMatching({ location: loc.Toolbar.Left, mode })
        );
      if (last)
        entries.push(
          ...ComponentRegistry.findComponentsMatching({ location: loc.Toolbar.Right, mode })
        );
    }
    if (first && depth > 0 && data.id !== 'Preferences') {
      entries.push(ToolbarBack);
    }
    if (first && WorkspaceStore.layoutMode() === 'popout') {
      entries.push(WindowTitle);
    }
    return entries;
  }

  render() {
    // Windows opened without a toolbar (the composer, for one) get no control rows.
    if (!AppEnv.getLoadSettings().toolbar) return null;
    // Window and menu controls draw nothing on a framed window, so on their own they must
    // not reserve a row (Activity and Settings would show an empty band).
    const entries = this._entries();
    const hasControls = entries.some(
      (c) => !['ToolbarWindowControls', 'ToolbarMenuControl'].includes(c.displayName)
    );
    if (!hasControls) return null;
    const name = this.props.band ? 'Band' : this.props.locations[0].Toolbar.id.split(':')[0];
    return (
      <div className="sheet-toolbar column-toolbar">
        <div
          role="toolbar"
          aria-label={COLUMN_ARIA_LABELS[name] || localized('Toolbar')}
          className={`toolbar-${name}`}
        >
          <Flexbox className="item-container" direction="row">
            {entries.map((Component) => (
              <Component key={Component.displayName} {...this.props} />
            ))}
            <ToolbarSpacer key="spacer-50" order={-50} />
            <ToolbarSpacer key="spacer+50" order={50} />
          </Flexbox>
        </div>
      </div>
    );
  }
}
