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

class DraftList extends React.Component<Record<string, never>> {
  static displayName = 'DraftList';
  static containerRequired = false;
  // Same bounds as the thread list, so the reader column is the one that grows.
  static containerStyles = {
    minWidth: DOMUtils.getWorkspaceCssNumberProperty('thread-list-min-width', 100),
    maxWidth: DOMUtils.getWorkspaceCssNumberProperty('thread-list-max-width', 3000),
  };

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

  _onRemoveFromView = () => {
    for (const draft of DraftListStore.dataSource().selection.items()) {
      Actions.destroyDraft(draft);
    }
  };
}

export default DraftList;
