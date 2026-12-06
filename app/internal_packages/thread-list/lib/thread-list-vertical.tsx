import React from 'react';
import { InjectedComponentSet } from 'mailspring-component-kit';
import { WorkspaceStore } from 'mailspring-exports';
import { ResizableRegion, ResizableHandle } from '../../../src/components/resizable-region';

class ThreadListVertical extends React.Component<
  Record<string, unknown>,
  { style: string; syncing: boolean }
> {
  static displayName = 'ThreadListVertical';
  static containerRequired = false;

  componentDidMount() {
    window.addEventListener('resize', this._onWindowResize);
  }

  componentWillUnmount() {
    window.removeEventListener('resize', this._onWindowResize);
  }

  // The list keeps its share of the window's height.
  _onWindowResize = () => this.forceUpdate();

  render() {
    const minHeight = 100;
    // Nido: a fraction of the window's height, 40% until the user drags it; values over 1
    // are pixels saved before that.
    const share = AppEnv.getThreadListVerticalHeight() || 0.4;
    const initialHeight = share > 1 ? share : Math.round(share * window.innerHeight);
    return (
      <>
        <ResizableRegion
          minHeight={minHeight}
          initialHeight={initialHeight}
          handle={ResizableHandle.Bottom}
          onResize={(h) => this._onResize(h)}
        >
          <InjectedComponentSet matching={{ role: 'ThreadList' }} />
        </ResizableRegion>
        <div style={{ flex: '1 1 0%' }}>
          <div className="thread-list-vertical">
            {/* The reader's actions live in the window's action band (sheet.tsx). */}
            <InjectedComponentSet
              matching={{ location: WorkspaceStore.Location.MessageList, modes: ['split'] }}
            />
          </div>
        </div>
      </>
    );
  }

  _onResize = (height: number) => {
    AppEnv.storeThreadListVerticalHeight(height / window.innerHeight);
  };
}

export default ThreadListVertical;
