/* eslint quote-props: 0 */

import React from 'react';
import { SignatureStore } from 'mailspring-exports';
import SignatureComposerDropdown from '../lib/signature-composer-dropdown';
import MTestUtils from '../../../spec/mailspring-test-utils';

const SIGNATURES = {
  '1': {
    id: '1',
    title: 'one',
    body: 'first test signature!',
  },
  '2': {
    id: '2',
    title: 'two',
    body: 'Here is my second sig!',
  },
};

describe('SignatureComposerDropdown', function signatureComposerDropdown() {
  beforeEach(() => {
    spyOn(SignatureStore, 'getSignatures').andReturn(SIGNATURES);
    spyOn(SignatureStore, 'selectedSignature');
    this.session = {
      changes: {
        add: jasmine.createSpy('add'),
      },
    };
    this.draft = {
      body: 'draft body',
    };
    this.button = MTestUtils.renderIntoDocument(
      <SignatureComposerDropdown {...({ draft: this.draft, session: this.session } as any)} />
    );
  });
  describe('the signatures menu', () => {
    const clickItem = (button: any, label: string) =>
      button
        ._signaturesMenu()
        .items.find((item) => item.label === label)
        .click();

    it('calls add signature with the correct signature', () => {
      const sigToAdd = SIGNATURES['2'];
      clickItem(this.button, sigToAdd.title);
      expect(this.button.props.session.changes.add).toHaveBeenCalledWith({
        body: `${this.button.props.draft.body}<br/><signature id="2">${sigToAdd.body}</signature>`,
      });
    });
    it('finds and removes the signature when no signature is clicked and there is a current signature', () => {
      this.draft = 'draft body<signature>Remove me</signature>';
      clickItem(this.button, 'No signature');
      expect(this.button.props.session.changes.add).toHaveBeenCalledWith({
        body: `${this.button.props.draft.body}`,
      });
    });
  });
});
