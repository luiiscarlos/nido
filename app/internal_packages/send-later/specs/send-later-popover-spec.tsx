import { fireEvent } from '@testing-library/react';
import { NidoMenu } from 'mailspring-component-kit';
import { popupSendLaterMenu } from '../lib/send-later-popover';

const rowLabeled = (label: string) =>
  Array.from(document.querySelectorAll('.nido-menu [role=menuitem]')).find((r) =>
    r.textContent.startsWith(label)
  );

describe('popupSendLaterMenu', function sendLaterMenu() {
  afterEach(() => {
    new NidoMenu().closePopup();
  });

  it('offers to unschedule when the draft is scheduled', () => {
    const onCancelSendLater = jasmine.createSpy('onCancelSendLater');
    popupSendLaterMenu({
      sendLaterDate: new Date(),
      onAssignSendLaterDate: () => {},
      onCancelSendLater,
    });
    fireEvent.click(rowLabeled('Unschedule Send'));
    expect(onCancelSendLater).toHaveBeenCalled();
  });

  it('has no unschedule row otherwise', () => {
    popupSendLaterMenu({ onAssignSendLaterDate: () => {}, onCancelSendLater: () => {} });
    expect(rowLabeled('Unschedule Send')).toBe(undefined);
  });
});
