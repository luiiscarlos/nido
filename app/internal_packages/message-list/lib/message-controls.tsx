/* eslint global-require: 0 */

import React from 'react';
import {
  localized,
  Actions,
  TaskQueue,
  GetMessageRFC2822Task,
  EmlUtils,
  Thread,
  Message,
  ComponentRegistry,
  FocusedPerspectiveStore,
  TaskFactory,
} from 'mailspring-exports';
import { RetinaImg, ButtonDropdown } from 'mailspring-component-kit';
import {
  Bug,
  Download,
  FileText,
  Forward,
  LucideIcon,
  Moon,
  Printer,
  Reply,
  ReplyAll,
  Sun,
  Terminal,
  Trash2,
} from 'lucide-react';
import { appIsDark, EMAIL_RENDER_MODE_KEY } from './subject-line-icons';

interface MessageControlsProps {
  thread: Thread;
  message: Message;
}

export default class MessageControls extends React.Component<MessageControlsProps> {
  static displayName = 'MessageControls';

  _items() {
    const reply = {
      name: localized('Reply'),
      image: 'ic-dropdown-reply.png',
      icon: Reply,
      select: this._onReply,
    };
    const replyAll = {
      name: localized('Reply All'),
      image: 'ic-dropdown-replyall.png',
      icon: ReplyAll,
      select: this._onReplyAll,
    };
    const forward = {
      name: localized('Forward'),
      image: 'ic-dropdown-forward.png',
      icon: Forward,
      select: this._onForward,
    };

    if (!this.props.message.canReplyAll()) {
      return [reply, forward];
    }
    const defaultReplyType = AppEnv.config.get('core.sending.defaultReplyType');
    return defaultReplyType === 'reply-all'
      ? [replyAll, reply, forward]
      : [reply, replyAll, forward];
  }

  _replyMenu(items: Array<{ name: string; icon: LucideIcon; select: () => void }>) {
    const { NidoMenu, NidoMenuItem } = require('mailspring-component-kit');
    const menu = new NidoMenu();
    items
      .slice(1)
      .forEach((item) =>
        menu.append(new NidoMenuItem({ label: item.name, icon: item.icon, click: item.select }))
      );
    return menu;
  }

  _onReply = () => {
    const { thread, message } = this.props;
    Actions.composeReply({
      thread,
      message,
      type: 'reply',
      behavior: 'prefer-existing-if-pristine',
    });
  };

  _onReplyAll = () => {
    const { thread, message } = this.props;
    Actions.composeReply({
      thread,
      message,
      type: 'reply-all',
      behavior: 'prefer-existing-if-pristine',
    });
  };

  _onForward = () => {
    const { thread, message } = this.props;
    Actions.composeForward({ thread, message });
  };

  _onDownloadEml = () => {
    const { message } = this.props;
    const defaultFilename = EmlUtils.defaultEmlFilename(message.subject);

    AppEnv.showSaveDialog(
      { defaultPath: defaultFilename, title: localized('Save Email') },
      async (savePath: string) => {
        if (!savePath) return;
        const task = new GetMessageRFC2822Task({
          messageId: message.id,
          accountId: message.accountId,
          filepath: savePath,
        });
        Actions.queueTask(task);
        await TaskQueue.waitForPerformRemote(task);
      }
    );
  };

  _onShowActionsMenu = (e: React.SyntheticEvent<HTMLElement>) => {
    const originRect = e.currentTarget.getBoundingClientRect();
    const {
      NidoMenu: SystemMenu,
      NidoMenuItem: SystemMenuItem,
    } = require('mailspring-component-kit');

    // Todo: refactor this so that message actions are provided
    // dynamically. Waiting to see if this will be used often.
    const menu = new SystemMenu();
    const item = (label: string, icon: LucideIcon, click: () => void) =>
      menu.append(new SystemMenuItem({ label, icon, click }));
    const separator = () => menu.append(new SystemMenuItem({ type: 'separator' }));

    item(localized('Reply'), Reply, this._onReply);
    if (this.props.message.canReplyAll()) {
      item(localized('Reply All'), ReplyAll, this._onReplyAll);
    }
    item(localized('Forward'), Forward, this._onForward);
    separator();
    item(localized('Download as .eml'), Download, this._onDownloadEml);
    item(localized('Print'), Printer, this._onPrint);
    if (appIsDark()) {
      const emailIsDark = AppEnv.config.get(EMAIL_RENDER_MODE_KEY) === 'dark';
      item(
        emailIsDark
          ? localized('Switch email view to light mode')
          : localized('Switch email view to dark mode'),
        emailIsDark ? Sun : Moon,
        () => AppEnv.config.set(EMAIL_RENDER_MODE_KEY, emailIsDark ? 'light' : 'dark')
      );
    }
    if (AppEnv.inDevMode()) {
      separator();
      item(localized('Log Data'), Terminal, this._onLogData);
      item(localized('Show Original'), FileText, this._onShowOriginal);
      item(localized('Copy Debug Info to Clipboard'), Bug, this._onCopyToClipboard);
    }

    // Plugins add rows here (Pin, Share); originRect anchors a popover to this menu's button.
    const actionItems = ComponentRegistry.findComponentsMatching({
      role: 'MessageActionMenuItem',
    }) as Array<{
      getMenuItem: (
        props: MessageControlsProps & { originRect?: DOMRect }
      ) => { label: string; icon?: LucideIcon; click: () => void } | null;
    }>;
    const actions = actionItems
      .map((ActionItem) => ActionItem.getMenuItem({ ...this.props, originRect }))
      .filter(Boolean);
    if (actions.length > 0) {
      separator();
      for (const action of actions) {
        item(action.label, action.icon, action.click);
      }
    }

    const { thread } = this.props;
    if (FocusedPerspectiveStore.current().canMoveThreadsTo([thread], 'trash')) {
      separator();
      item(localized('Delete'), Trash2, this._onDelete);
    }

    menu.popup({});
  };

  _onPrint = () => {
    // Same markup the old subject-line button printed: the whole message-list root.
    const root = document.getElementById('message-list')?.parentElement;
    if (root) Actions.printThread(this.props.thread, root.innerHTML);
  };

  _onDelete = () => {
    Actions.queueTasks(
      TaskFactory.tasksForMovingToTrash({
        threads: [this.props.thread],
        source: 'Message Controls',
      })
    );
    Actions.popSheet();
  };

  _onShowOriginal = async () => {
    const { message } = this.props;
    const filepath = require('path').join(
      require('@electron/remote').app.getPath('temp'),
      message.id
    );
    const task = new GetMessageRFC2822Task({
      messageId: message.id,
      accountId: message.accountId,
      filepath,
    });
    Actions.queueTask(task);
    await TaskQueue.waitForPerformRemote(task);

    // The task can reach "complete" status even when it failed remotely (eg.
    // the message could not be fetched from the server), in which case the
    // file is never written. Verify it exists before trying to display it.
    if (!require('fs').existsSync(filepath)) {
      AppEnv.showErrorDialog(
        localized('Could not retrieve the original message. Please try again.')
      );
      return;
    }

    const { BrowserWindow } = require('@electron/remote');
    const win = new BrowserWindow({
      width: 800,
      height: 600,
      title: `${message.subject} - RFC822`,
      webPreferences: {
        javascript: false,
        nodeIntegration: false,
      },
    });
    win.loadURL(`file://${filepath}`).catch((err: Error) => {
      console.error('Show Original window failed to load:', err);
    });
  };

  _onLogData = () => {
    console.log(this.props.message);
    (window as any).__message = this.props.message;
    (window as any).__thread = this.props.thread;
    console.log('Also now available in window.__message and window.__thread');
  };

  _onCopyToClipboard = () => {
    const { message, thread } = this.props;
    const data = `
      AccountID: ${message.accountId}
      Message ID: ${message.id}
      Message Metadata: ${JSON.stringify(message.pluginMetadata, null, '  ')}
      Thread ID: ${thread.id}
      Thread Metadata: ${JSON.stringify(thread.pluginMetadata, null, '  ')}
    `;
    require('@electron/remote').clipboard.writeText(data);
  };

  render() {
    const items = this._items();
    return (
      <div className="message-actions-wrap" onClick={(e) => e.stopPropagation()}>
        {/* Nido: the reader's primary action (mockup accent pill), labelled with the default
            reply for this message: Reply or Reply All. */}
        <ButtonDropdown
          className="nido-reply"
          primaryItem={
            <>
              <RetinaImg name={items[0].image} mode={RetinaImg.Mode.ContentIsMask} />
              {items[0].name}
            </>
          }
          primaryTitle={items[0].name}
          primaryClick={items[0].select}
          popupMenu={() => this._replyMenu(items)}
        />
        <div
          className="message-actions-ellipsis"
          tabIndex={-1}
          onClick={this._onShowActionsMenu}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              this._onShowActionsMenu(e);
            }
          }}
        >
          <RetinaImg
            name={'message-actions-ellipsis.png'}
            mode={RetinaImg.Mode.ContentIsMask}
            aria-hidden="true"
          />
        </div>
      </div>
    );
  }
}
