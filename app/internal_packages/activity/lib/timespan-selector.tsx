import moment from 'moment';
import React from 'react';
import { localized } from 'mailspring-exports';
import { NidoSelect } from 'mailspring-component-kit';
import { getTimespanOptions, Timespan } from './timespan';

export default class TimespanSelector extends React.Component<{
  timespan: Timespan;
  onChange: (id: string) => void;
}> {
  render() {
    const { id, startDate, endDate } = this.props.timespan;

    const options = getTimespanOptions();

    const longFormat = id.startsWith('month')
      ? localized('MMMM Do, h:mmA')
      : localized('dddd MMMM Do, h:mmA');
    const endFormat =
      endDate.diff(moment(), 'days') === 0 ? localized('Now') : endDate.format(longFormat);
    return (
      <div className="timespan-selector">
        <div className="timespan-text">{`${startDate.format(longFormat)} - ${endFormat}`}</div>
        <NidoSelect
          className="hidden-on-web"
          label={localized('Timespan')}
          value={id}
          options={options.map((item) =>
            item.divider ? { label: '', separator: true } : { value: item.id, label: item.name }
          )}
          onChange={(v) => this.props.onChange(v)}
        />
      </div>
    );
  }
}
