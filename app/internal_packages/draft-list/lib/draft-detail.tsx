import React from 'react';
import { localized, ComponentRegistry, FocusedContentStore, Message } from 'mailspring-exports';
import { ListensToFluxStore } from 'mailspring-component-kit';

// Nido: the reader column of the Drafts view, styled like the reader's new message.
function DraftDetail({ draft }: { draft: Message | null }) {
  if (!draft) {
    return <div className="nido-reader-empty">{localized('No draft open')}</div>;
  }
  const Composer = ComponentRegistry.findComponentsMatching({ role: 'Composer' })[0];
  return (
    <div className="nido-new-message">
      <div className="nido-new-message-head">
        <h2>{localized('Draft')}</h2>
      </div>
      <Composer
        key={draft.headerMessageId}
        headerMessageId={draft.headerMessageId}
        className="composer-full-window"
      />
    </div>
  );
}

const DraftDetailContainer = ListensToFluxStore(DraftDetail, {
  stores: [FocusedContentStore],
  getStateFromStores: () => ({ draft: FocusedContentStore.focused('draft') }),
});
DraftDetailContainer.displayName = 'DraftDetail';
(DraftDetailContainer as any).containerStyles = { minWidth: 480, maxWidth: 999999 };

export default DraftDetailContainer;
