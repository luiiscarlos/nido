import React from 'react';
import { localized, Actions } from 'mailspring-exports';
import { SquarePen } from 'lucide-react';

export default class ComposeButton extends React.Component {
  static displayName = 'ComposeButton';

  _onNewCompose = () => {
    Actions.composeNewBlankDraft();
  };

  render() {
    return (
      <button
        className="btn btn-toolbar item-compose"
        title={localized('Compose new message')}
        aria-label={localized('Compose new message')}
        onClick={this._onNewCompose}
      >
        <SquarePen size={16} strokeWidth={1.6} aria-hidden="true" />
        <span className="item-compose-label">{localized('Compose')}</span>
      </button>
    );
  }
}
