import React from 'react';
import { InjectedComponentSet } from 'mailspring-component-kit';
import { localized, WorkspaceStore } from 'mailspring-exports';
import { ResizableRegion, ResizableHandle } from '../../../src/components/resizable-region';

class ThreadListVertical extends React.Component<
  Record<string, unknown>,
  { style: string; syncing: boolean }
> {
  static displayName = 'ThreadListVertical';
  static containerRequired = false;

  render() {
    const minHeight = 100;
    const initialHeight = AppEnv.getThreadListVerticalHeight() || 400;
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
            {/* Same markup as a column toolbar (sheet-toolbar.tsx) so the reader bar keeps its
                grouping, separators and labels. */}
            <div className="sheet-toolbar column-toolbar">
              <div
                role="toolbar"
                aria-label={localized('Message toolbar')}
                className="toolbar-MessageList"
              >
                <InjectedComponentSet
                  className="item-container"
                  matching={{
                    location: WorkspaceStore.Location.MessageList.Toolbar,
                    modes: ['split'],
                  }}
                />
              </div>
            </div>
            <InjectedComponentSet
              matching={{ location: WorkspaceStore.Location.MessageList, modes: ['split'] }}
            />
          </div>
        </div>
      </>
    );
  }

  _onResize = (height: number) => {
    AppEnv.storeThreadListVerticalHeight(height);
  };
}

export default ThreadListVertical;
