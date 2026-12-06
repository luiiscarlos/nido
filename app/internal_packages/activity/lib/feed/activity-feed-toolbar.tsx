import React from 'react';
import { localized } from 'mailspring-exports';
import { NidoSelect } from 'mailspring-component-kit';
import { eventCountLabel } from '../activity-events';
import { SegmentedControl } from '../segmented-control';
import { ExportMenu, ToolbarSearch } from '../toolbar-controls';

export type EventKind = 'all' | 'open' | 'click';
export type GroupBy = 'none' | 'recipient' | 'message';

export interface ActivityFeedFilters {
  search: string;
  kind: EventKind;
  collapseRepeats: boolean;
  groupBy: GroupBy;
}

interface ActivityFeedToolbarProps {
  filters: ActivityFeedFilters;
  eventCount: number;
  onChange: (patch: Partial<ActivityFeedFilters>) => void;
  onExport: () => void;
}

export function ActivityFeedToolbar({
  filters,
  eventCount,
  onChange,
  onExport,
}: ActivityFeedToolbarProps) {
  const { search, kind, collapseRepeats, groupBy } = filters;
  const groupByOptions: { id: GroupBy; name: string }[] = [
    { id: 'none', name: localized('None') },
    { id: 'recipient', name: localized('Recipient') },
    { id: 'message', name: localized('Message') },
  ];
  return (
    <>
      <div className="activity-toolbar">
        <ToolbarSearch
          placeholder={localized('Search by recipient, subject, or link…')}
          value={search}
          onChange={(v) => onChange({ search: v })}
        />
        <div className="spacer" />
        <div className="event-count">{eventCountLabel(eventCount)}</div>
        <ExportMenu disabled={eventCount === 0} onCsv={onExport} />
      </div>
      <div className="activity-toolbar">
        <SegmentedControl<EventKind>
          value={kind}
          onChange={(id) => onChange({ kind: id })}
          options={[
            { id: 'all', label: localized('All') },
            { id: 'open', label: localized('Opens') },
            { id: 'click', label: localized('Clicks') },
          ]}
        />
        <div className="group-by">
          <span className="group-by-label">{localized('Group by')}</span>
          <NidoSelect
            label={localized('Group by')}
            value={groupBy}
            options={groupByOptions.map((o) => ({ value: o.id, label: o.name }))}
            onChange={(v) => onChange({ groupBy: v })}
          />
        </div>
        <label className="toolbar-checkbox">
          <input
            type="checkbox"
            checked={collapseRepeats}
            onChange={(e) => onChange({ collapseRepeats: e.target.checked })}
          />
          {localized('Collapse repeated events')}
        </label>
      </div>
    </>
  );
}
ActivityFeedToolbar.displayName = 'ActivityFeedToolbar';
