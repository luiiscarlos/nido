import React from 'react';
import ReactDOM from 'react-dom';
import { Actions, localized } from 'mailspring-exports';
import { BindGlobalCommands } from 'mailspring-component-kit';
import { Plus } from 'lucide-react';
import { QuickEventPopover } from './quick-event-popover';

export class QuickEventButton extends React.Component<Record<string, unknown>> {
  static displayName = 'QuickEventButton';

  _openPopover = () => {
    const el = ReactDOM.findDOMNode(this) as HTMLElement;
    if (!el) return;
    const buttonRect = el.getBoundingClientRect();
    Actions.openPopover(<QuickEventPopover />, { originRect: buttonRect, direction: 'down' });
  };

  onClick = (event: React.MouseEvent) => {
    event.stopPropagation();
    this._openPopover();
  };

  render() {
    return (
      <BindGlobalCommands commands={{ 'core:add-item': this._openPopover }}>
        <button
          className="btn calendar-new-event"
          title={localized('Create new event')}
          onClick={this.onClick}
        >
          <Plus size={16} strokeWidth={1.6} aria-hidden="true" />
          {localized('New Event')}
        </button>
      </BindGlobalCommands>
    );
  }
}
