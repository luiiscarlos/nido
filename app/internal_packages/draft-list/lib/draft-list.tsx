import React from 'react';
import { Actions, Message, DOMUtils } from 'mailspring-exports';
import {
  FluxContainer,
  FocusContainer,
  EmptyListState,
  MultiselectList,
} from 'mailspring-component-kit';
import DraftListStore from './draft-list-store';
import * as DraftListColumns from './draft-list-columns';

// A draft opens in its own window, which takes a moment to load: its row shows it is opening.
const OPENING_FEEDBACK_MS = 4000;

class DraftList extends React.Component<Record<string, never>, { opening: string | null }> {
  static displayName = 'DraftList';
  static containerRequired = false;

  state = { opening: null };
  _openingTimer: ReturnType<typeof setTimeout>;

  componentWillUnmount() {
    clearTimeout(this._openingTimer);
  }

  render() {
    return (
      <FluxContainer
        stores={[DraftListStore]}
        getStateFromStores={() => {
          return { dataSource: DraftListStore.dataSource() };
        }}
      >
        <FocusContainer collection="draft">
          <MultiselectList
            className="thread-list thread-list-narrow draft-list"
            columns={DraftListColumns.Narrow}
            onDoubleClick={this._onDoubleClick}
            EmptyComponent={EmptyListState}
            keymapHandlers={this._keymapHandlers()}
            itemPropsProvider={this._itemPropsProvider}
            itemHeight={DOMUtils.getWorkspaceCssNumberProperty(
              'thread-list-item-height-narrow',
              85
            )}
          />
        </FocusContainer>
      </FluxContainer>
    );
  }
  _itemPropsProvider = (draft: Message) => {
    const props: any = {};
    if ((draft as any).uploadTaskId) {
      props.className = 'sending';
    } else if (draft.headerMessageId === this.state.opening) {
      props.className = 'opening';
    }
    return props;
  };

  _keymapHandlers = () => {
    return {
      'core:delete-item': this._onRemoveFromView,
      'core:gmail-remove-from-view': this._onRemoveFromView,
      'core:remove-from-view': this._onRemoveFromView,
    };
  };

  _onDoubleClick = (draft: Message) => {
    if (!(draft as any).uploadTaskId) {
      this.setState({ opening: draft.headerMessageId });
      clearTimeout(this._openingTimer);
      this._openingTimer = setTimeout(() => this.setState({ opening: null }), OPENING_FEEDBACK_MS);
      Actions.composePopoutDraft(draft.headerMessageId);
    }
  };

  _onRemoveFromView = () => {
    for (const draft of DraftListStore.dataSource().selection.items()) {
      Actions.destroyDraft(draft);
    }
  };
}

export default DraftList;
