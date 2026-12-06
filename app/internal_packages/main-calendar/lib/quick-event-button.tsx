import React from 'react';
import ReactDOM from 'react-dom';
import { Actions, localized } from 'mailspring-exports';
import { BindGlobalCommands } from 'mailspring-component-kit';
import { Plus } from 'lucide-react';
import { QuickEventPopover } from './quick-event-popover';

// Matches .quick-event-popover's width in main-calendar.less.
const POPOVER_WIDTH = 380;

export class QuickEventButton extends React.Component<Record<string, unknown>> {
  static displayName = 'QuickEventButton';

  _openPopover = () => {
    const el = ReactDOM.findDOMNode(this) as HTMLElement;
    if (!el) return;
    const { top, left, height } = el.getBoundingClientRect();
    // FixedPopover centres on its origin; an origin as wide as the popover left-aligns it with the button.
    const originRect = { top, left, height, width: POPOVER_WIDTH };
    Actions.openPopover(<QuickEventPopover />, { originRect, direction: 'down' });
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
          aria-label={localized('New Event')}
          onClick={this.onClick}
        >
          <Plus size={16} strokeWidth={1.6} aria-hidden="true" />
          <span className="calendar-new-event-label">{localized('New Event')}</span>
        </button>
      </BindGlobalCommands>
    );
  }
}
