import React from 'react';
import {
  Actions,
  Utils,
  FolderSyncProgressStore,
  TaskQueue,
  SendDraftTask,
  GetManyRFC2822Task,
  Task,
} from 'mailspring-exports';

import { SyncbackActivity } from './syncback-activity';
import { ExportActivity } from './export-activity';

const SEND_TASK_CLASSES = [SendDraftTask];

interface ActivitySidebarState {
  tasks: any[];
  syncSummary: { phrase: any; progress: number };
  syncState: { [accountId: string]: { [folderPath: string]: any } };
  expanded: boolean;
}

export default class ActivitySidebar extends React.Component<
  Record<string, unknown>,
  ActivitySidebarState
> {
  static displayName = 'ActivitySidebar';

  static containerRequired = false;

  static containerStyles = {
    minWidth: 165,
    maxWidth: 400,
  };

  _unlisteners: Array<() => void>;

  constructor(props: Record<string, unknown>) {
    super(props);
    this.state = Object.assign({ expanded: false }, this._getStateFromStores(false));
  }

  _onDataChanged = () => {
    this.setState(this._getStateFromStores(this.state.expanded));
  };

  _getStateFromStores = (isExpanded: boolean) => {
    return {
      tasks: TaskQueue.queue(),

      // Sync state changes often and isn't rendered unless we're expanded.
      // To keep updates infrequent we only set it when expanded and use SCU.
      syncSummary: FolderSyncProgressStore.getSummary(),
      syncState: isExpanded ? FolderSyncProgressStore.getSyncState() : {},
    };
  };

  shouldComponentUpdate(nextProps: Record<string, unknown>, nextState: ActivitySidebarState) {
    return !Utils.isEqualReact(nextState, this.state);
  }

  componentDidMount() {
    this._unlisteners = [
      TaskQueue.listen(this._onDataChanged),
      FolderSyncProgressStore.listen(this._onDataChanged),
      Actions.expandSyncState.listen(this._onExpand),
    ];
  }

  _onExpand = () => {
    this.setState(Object.assign({ expanded: true }, this._getStateFromStores(true)));
  };

  _onCollapse = () => {
    this.setState({ expanded: false, syncState: {} });
  };

  componentWillUnmount() {
    for (const unlisten of this._unlisteners) {
      unlisten();
    }
  }

  render() {
    const { tasks } = this.state;

    const sendTasks: SendDraftTask[] = [];
    const exportTasks: GetManyRFC2822Task[] = [];
    tasks.forEach((task) => {
      if (SEND_TASK_CLASSES.some((klass) => task instanceof klass)) {
        sendTasks.push(task);
      } else if (task instanceof GetManyRFC2822Task) {
        exportTasks.push(task);
      }
    });

    return (
      <div className="sidebar-activity-floating-container">
        <div className="sidebar-activity">
          {sendTasks.length ? <SyncbackActivity tasks={sendTasks} /> : null}
          {exportTasks.length ? <ExportActivity tasks={exportTasks} /> : null}
          {/* Nido: sync progress and background tasks show in the sidebar's fixed sync line
              (SyncStatusLine), so the footer never jumps while mail syncs. */}
        </div>
      </div>
    );
  }
}
