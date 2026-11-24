import React, { useContext, useMemo, useCallback } from 'react';
import {
  localized,
  AccountStore,
  WorkspaceStore,
  SheetDepthContext,
  Thread,
} from 'mailspring-exports';
import { RetinaImg, KeyCommandsRegion, RovingTabIndexToolbar } from 'mailspring-component-kit';

import { showMoveMenu, showLabelMenu } from './category-menus';

// Both buttons open a menu, so they always end in a chevron (with or without their label).
const menuChevron = (
  <RetinaImg
    name="dropdown-chevron.png"
    mode={RetinaImg.Mode.ContentIsMask}
    className="nido-btn-chevron"
    aria-hidden="true"
  />
);

// This sets the folder / label on one or more threads.
const MovePicker: React.FC<{ items: Thread[] }> & { containerRequired?: boolean } = ({ items }) => {
  const sheetDepth = useContext(SheetDepthContext);

  // If the threads we're picking categories for change, (like when they
  // get their categories updated), we expect our parents to pass us new
  // props. We don't listen to the DatabaseStore ourselves.
  const account = useMemo(() => AccountStore.accountForItems(items), [items]);

  const onOpenMovePopover = useCallback(() => {
    if (items.length === 0) return;
    if (sheetDepth !== WorkspaceStore.sheetStack().length - 1) return;
    showMoveMenu(items, account);
  }, [items, account, sheetDepth]);

  const onOpenLabelsPopover = useCallback(() => {
    if (items.length === 0) return;
    if (sheetDepth !== WorkspaceStore.sheetStack().length - 1) return;
    showLabelMenu(items, account);
  }, [items, account, sheetDepth]);

  if (!account) {
    return <span />;
  }

  const handlers: Record<string, () => void> = {
    'core:change-folders': onOpenMovePopover,
  };
  if (account.usesLabels()) {
    handlers['core:change-labels'] = onOpenLabelsPopover;
  }

  return (
    <RovingTabIndexToolbar
      label={localized('Category Actions')}
      className="button-group"
      style={{ order: -103 }}
    >
      <KeyCommandsRegion globalHandlers={handlers}>
        <button
          tabIndex={-1}
          title={localized('Move to Folder')}
          aria-label={localized('Move to Folder')}
          onClick={onOpenMovePopover}
          className={'btn btn-toolbar btn-category-picker nido-labeled nido-labeled-2'}
        >
          <RetinaImg
            name={'toolbar-movetofolder.png'}
            mode={RetinaImg.Mode.ContentIsMask}
            aria-hidden="true"
          />
          <span className="nido-btn-label">{localized('Move to')}</span>
          {menuChevron}
        </button>
        {account.usesLabels() && (
          <button
            tabIndex={-1}
            title={localized('Apply Label')}
            aria-label={localized('Apply Label')}
            onClick={onOpenLabelsPopover}
            className={'btn btn-toolbar btn-category-picker nido-labeled nido-labeled-3'}
          >
            <RetinaImg
              name={'toolbar-tag.png'}
              mode={RetinaImg.Mode.ContentIsMask}
              aria-hidden="true"
            />
            <span className="nido-btn-label">{localized('Label as')}</span>
            {menuChevron}
          </button>
        )}
      </KeyCommandsRegion>
    </RovingTabIndexToolbar>
  );
};
MovePicker.displayName = 'MovePicker';
MovePicker.containerRequired = false;

export default MovePicker;
