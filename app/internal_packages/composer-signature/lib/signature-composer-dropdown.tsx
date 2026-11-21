import React from 'react';
import {
  localized,
  Actions,
  SignatureStore,
  DraftEditingSession,
  Account,
  ISignature,
  ISignatureSet,
  MessageWithEditorState,
} from 'mailspring-exports';
import { RetinaImg, ButtonDropdown } from 'mailspring-component-kit';

import { applySignature, currentSignatureIdSlate, currentSignatureId } from './signature-utils';

export default class SignatureComposerDropdown extends React.Component<
  {
    draft: MessageWithEditorState;
    draftFromEmail: string;
    session: DraftEditingSession;
    accounts: Account[];
  },
  { signatures: ISignatureSet }
> {
  static displayName = 'SignatureComposerDropdown';

  static containerRequired = false;

  _staticIcon = (
    <RetinaImg
      className="signature-button"
      name="top-signature-dropdown.png"
      mode={RetinaImg.Mode.ContentIsMask}
    />
  );

  unsubscribers: Array<() => void>;

  constructor(props) {
    super(props);
    this.state = this._getStateFromStores();
  }

  componentDidMount = () => {
    this.unsubscribers = [
      SignatureStore.listen(() => {
        this.setState(this._getStateFromStores());
      }),
    ];
  };

  componentDidUpdate(previousProps: { draftFromEmail: string }) {
    if (previousProps.draftFromEmail !== this.props.draftFromEmail) {
      const nextDefaultSignature = SignatureStore.signatureForEmail(this.props.draftFromEmail);
      window.requestAnimationFrame(() => {
        this._onChangeSignature(nextDefaultSignature);
      });
    }
  }

  componentWillUnmount() {
    this.unsubscribers.forEach((unsubscribe) => unsubscribe());
  }

  _getStateFromStores() {
    return {
      signatures: SignatureStore.getSignatures(),
    };
  }

  _onChangeSignature = (sig: ISignature | null) => {
    let body;
    if (sig) {
      body = applySignature(this.props.draft.body, sig);
    } else {
      body = applySignature(this.props.draft.body, null);
    }
    this.props.session.changes.add({ body });
  };

  _signaturesMenu = () => {
    const { NidoMenu, NidoMenuItem } = require('mailspring-component-kit');
    const currentId = AppEnv.inSpecMode()
      ? currentSignatureId(this.props.draft.body)
      : currentSignatureIdSlate(this.props.draft.bodyEditorState);

    const menu = new NidoMenu();
    menu.append(
      new NidoMenuItem({
        label: localized('No signature'),
        type: 'checkbox',
        checked: !currentId,
        click: () => this._onChangeSignature(null),
      })
    );
    Object.values(this.state.signatures).forEach((sig) =>
      menu.append(
        new NidoMenuItem({
          label: sig.title,
          type: 'checkbox',
          checked: currentId === sig.id,
          click: () => this._onChangeSignature(sig),
        })
      )
    );
    menu.append(new NidoMenuItem({ type: 'separator' }));
    menu.append(
      new NidoMenuItem({
        label: localized('Edit Signatures...'),
        click: () => {
          Actions.switchPreferencesTab('Signatures');
          Actions.openPreferences();
        },
      })
    );
    return menu;
  };

  render() {
    if (this.props.draft.plaintext) {
      return <span />;
    }
    return (
      <div className="signature-button-dropdown">
        <ButtonDropdown
          bordered={false}
          primaryItem={this._staticIcon}
          popupMenu={this._signaturesMenu}
        />
      </div>
    );
  }
}
