import React from 'react';
import { CSSTransition, TransitionGroup } from 'react-transition-group';
import { localized, WorkspaceStore } from 'mailspring-exports';

import Sheet from './sheet';
import WindowTitlebar from './window-titlebar';
import AppRail from './app-rail';
import { Flexbox } from './components/flexbox';
import { InjectedComponentSet } from './components/injected-component-set';
import { SheetDeclaration } from './flux/stores/workspace-store';
import { Disposable } from 'rx-core';

interface SheetContainerState {
  stack: SheetDeclaration[];
  mode: string;
  error?: string;
}

/*
Marks a stacked-under subtree inert, so it takes no focus and no pointer events.

Spread rather than written as `inert={...}`: `inert` is a real HTML attribute that React
passes straight through, but it is absent from React 17's JSX types. The augmentation in
types/react-ext.d.ts declares it and does not take effect, because two copies of
@types/react are installed - one under app/node_modules, one at the repo root - and both
register a global JSX namespace, so the copy that wins the JSX check is not the copy the
`declare module 'react'` augmentation merges into. Spreading sidesteps the attribute-name
check without asserting anything about the element.
*/
function inertWhenStacked(stacked: boolean): { inert?: '' } {
  return stacked ? { inert: '' } : {};
}

export default class SheetContainer extends React.Component<
  Record<string, unknown>,
  SheetContainerState
> {
  static displayName = 'SheetContainer';

  unsubscribe?: () => void;
  windowPropsDisposable?: Disposable;
  rootRef = React.createRef<HTMLDivElement>();

  constructor(props) {
    super(props);
    this.state = this._getStateFromStores();
  }

  componentDidMount() {
    this.unsubscribe = WorkspaceStore.listen(this._onStoreChange);
    // A hot window mounts with the empty window's load settings and receives the real
    // ones (including `toolbar`) only when it is assigned a window type.
    this.windowPropsDisposable = AppEnv.onWindowPropsReceived(this._onStoreChange);
  }

  // A new page (Mail, Calendar, Contacts…) fades in; sheets stacked on top slide instead
  // (workspace.less). Same timing as @duration-fast and @ease-nido.
  componentDidUpdate(_prevProps, prevState: SheetContainerState) {
    if (prevState.stack[0]?.id !== this.state.stack[0]?.id) {
      this.rootRef.current?.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 120,
        easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
      });
    }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    // We don't currently display the error, but we need to call setState within
    // this function or the component does not re-render after being reset.
    this.setState({ error: error.stack });
    AppEnv.reportError(error);
  }

  componentWillUnmount() {
    if (this.unsubscribe) {
      this.unsubscribe();
    }
    if (this.windowPropsDisposable) {
      this.windowPropsDisposable.dispose();
    }
  }

  _getStateFromStores() {
    return {
      stack: WorkspaceStore.sheetStack(),
      mode: WorkspaceStore.layoutMode(),
    };
  }

  _onColumnSizeChanged = () => {
    window.dispatchEvent(new Event('resize'));
  };

  _onStoreChange = () => {
    this.setState(this._getStateFromStores());
  };

  render() {
    const totalSheets = this.state.stack.length;
    const topSheet = this.state.stack[totalSheets - 1];

    if (!topSheet) {
      return <div />;
    }

    const sheetComponents = this.state.stack.map((sheet, index) => (
      <Sheet
        data={sheet}
        depth={index}
        key={index > 0 ? `${index}:${sheet.id}` : `root`}
        onColumnSizeChanged={this._onColumnSizeChanged}
      />
    ));

    const hasRail = AppEnv.getWindowType() === 'default';

    return (
      <Flexbox
        direction="column"
        className={`layout-mode-${this.state.mode}${hasRail ? ' has-app-rail' : ''}`}
        style={{ overflow: 'hidden' }}
      >
        {process.platform === 'win32' && AppEnv.getLoadSettings().frame !== false && (
          <WindowTitlebar />
        )}
        {hasRail && <AppRail />}
        {/* Nido: no toolbar band; each column draws its own controls (sheet.tsx). */}

        <div style={{ order: 1, zIndex: 2 }}>
          <InjectedComponentSet
            matching={{ locations: [topSheet.Header, WorkspaceStore.Sheet.Global.Header] }}
            direction="column"
            id={topSheet.id}
          />
        </div>

        <main
          style={{ order: 2, flex: 1, position: 'relative', zIndex: 1 }}
          aria-label={localized('Email workspace')}
        >
          <div ref={this.rootRef} {...inertWhenStacked(totalSheets > 1)}>
            {sheetComponents[0]}
          </div>
          <TransitionGroup component={null}>
            {sheetComponents.slice(1).map((comp) => (
              <CSSTransition key={comp.key} classNames="sheet-stack" timeout={125}>
                {comp}
              </CSSTransition>
            ))}
          </TransitionGroup>
        </main>

        <footer style={{ order: 3, zIndex: 4 }}>
          <InjectedComponentSet
            matching={{ locations: [topSheet.Footer, WorkspaceStore.Sheet.Global.Footer] }}
            direction="column"
            id={topSheet.id}
          />
        </footer>
      </Flexbox>
    );
  }
}
