import classNames from 'classnames';
import React from 'react';
import { PenLine } from 'lucide-react';
import { Utils, DraftStore, Actions, localized, Thread, Message } from 'mailspring-exports';

import MessageItem from './message-item';

interface MessageItemContainerProps {
  thread: Thread;
  message: Message;
  messages: Message[];
  collapsed: boolean;
  isMostRecent: boolean;
  isBeforeReplyArea: boolean;
  scrollTo: () => void;
}

interface MessageItemContainerState {
  isSending: boolean;
}

export default class MessageItemContainer extends React.Component<
  MessageItemContainerProps,
  MessageItemContainerState
> {
  static displayName = 'MessageItemContainer';

  _unlisten: () => void;
  _messageComponent: MessageItem | React.ComponentType<any>;

  constructor(props: MessageItemContainerProps, context: object) {
    super(props, context);
    this.state = this._getStateFromStores();
  }

  componentDidMount() {
    if (this.props.message.draft) {
      this._unlisten = DraftStore.listen(this._onSendingStateChanged);
    }
  }

  componentDidUpdate(prevProps: MessageItemContainerProps) {
    if (prevProps.message !== this.props.message || prevProps.thread !== this.props.thread) {
      this.setState(this._getStateFromStores(this.props));
    }
  }

  shouldComponentUpdate(
    nextProps: MessageItemContainerProps,
    nextState: MessageItemContainerState
  ) {
    return !Utils.isEqualReact(nextProps, this.props) || !Utils.isEqualReact(nextState, this.state);
  }

  componentWillUnmount() {
    if (this._unlisten) {
      this._unlisten();
    }
  }

  focus = () => {
    this._messageComponent['focus'] && this._messageComponent['focus']();
  };

  _classNames() {
    return classNames({
      draft: this.props.message.draft,
      unread: this.props.message.unread,
      collapsed: this.props.collapsed,
      'message-item-wrap': true,
      'before-reply-area': this.props.isBeforeReplyArea,
    });
  }

  _onSendingStateChanged = ({ headerMessageId }) => {
    if (headerMessageId === this.props.message.headerMessageId) {
      this.setState(this._getStateFromStores());
    }
  };

  _getStateFromStores(props = this.props) {
    return {
      isSending: DraftStore.isSendingDraft(props.message.headerMessageId),
    };
  }

  _renderMessage({ pending }: { pending: boolean }) {
    return (
      <MessageItem
        ref={(cm) => {
          this._messageComponent = cm;
        }}
        pending={pending}
        thread={this.props.thread}
        message={this.props.message}
        messages={this.props.messages}
        className={this._classNames()}
        collapsed={this.props.collapsed}
        isMostRecent={this.props.isMostRecent}
      />
    );
  }

  // Nido: replies are written in their own window, so a draft shows here as a row that
  // reopens that window, not as an inline composer.
  _renderDraftRow() {
    const { message } = this.props;
    const open = () => Actions.composePopoutDraft(message.headerMessageId);
    return (
      <div
        className={`${this._classNames()} draft-row`}
        role="button"
        tabIndex={0}
        onClick={open}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            open();
          }
        }}
      >
        <PenLine size={16} strokeWidth={1.6} aria-hidden="true" />
        <span className="draft-row-label">{localized('Draft')}</span>
        <span className="draft-row-snippet">{message.snippet || localized('(No Subject)')}</span>
        <span className="draft-row-action">{localized('Continue writing')}</span>
      </div>
    );
  }

  render() {
    if (this.state.isSending) {
      return this._renderMessage({ pending: true });
    }
    if (this.props.message.draft) {
      return this._renderDraftRow();
    }
    return this._renderMessage({ pending: false });
  }
}
