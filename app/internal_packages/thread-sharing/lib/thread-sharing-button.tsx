import React from 'react';
import { localized, Actions, ReactDOM, Thread } from 'mailspring-exports';
import { RetinaImg, BindGlobalCommands } from 'mailspring-component-kit';
import ThreadSharingPopover from './thread-sharing-popover';
import { isShared } from './main';

export default class ThreadSharingButton extends React.Component<{ items: any[]; thread: Thread }> {
  static displayName = 'ThreadSharingButton';

  static containerRequired = false;

  componentDidUpdate(prevProps: { items: any[]; thread: Thread }) {
    if (prevProps.thread.id !== this.props.thread.id) {
      Actions.closePopover();
    }
  }

  _onClick = () => {
    const { thread } = this.props;

    Actions.openPopover(<ThreadSharingPopover thread={thread} accountId={thread.accountId} />, {
      originRect: (ReactDOM.findDOMNode(this) as HTMLElement).getBoundingClientRect(),
      direction: 'down',
    });
  };

  _onCopyMailboxLink = () => {
    // Note: This is the mailbox link, not the thread sharing link, but they are managed together
    // since this plugin also implements the receiving side (_onOpenThreadFromWeb).
    navigator.clipboard
      .writeText(this.props.thread.getMailboxPermalink())
      .catch((err) => console.error('Failed to copy to clipboard:', err));
  };

  render() {
    const several = this.props.items && this.props.items.length > 1;
    const item = this.props.items[0];

    return (
      <BindGlobalCommands
        commands={{
          'core:share-item-link': () => !several && this._onClick(),
          'core:copy-mailbox-link': () => !several && this._onCopyMailboxLink(),
        }}
      >
        <button
          className={`btn btn-toolbar thread-sharing-button nido-labeled nido-labeled-3 ${!several && isShared(item) && 'active'}`}
          disabled={several}
          title={several ? localized('Only for one thread') : localized('Share')}
          style={{ marginRight: 0 }}
          onClick={this._onClick}
        >
          <RetinaImg name="ic-toolbar-native-share.png" mode={RetinaImg.Mode.ContentIsMask} />
          <span className="nido-btn-label">{localized('Share')}</span>
        </button>
      </BindGlobalCommands>
    );
  }
}
