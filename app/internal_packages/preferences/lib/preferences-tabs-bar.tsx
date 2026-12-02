import React from 'react';
import fs from 'fs';
import classNames from 'classnames';

import { Search } from 'lucide-react';
import { RetinaImg } from 'mailspring-component-kit';
import { Actions, PreferencesUIStoreTab, Utils, localized } from 'mailspring-exports';
import { fold, searchSettings } from './settings-index';

interface PreferencesTabItemProps {
  selection: {
    accountId: string;
    tabId: string;
  };
  tabItem?: PreferencesUIStoreTab;
}

class PreferencesTabItem extends React.Component<PreferencesTabItemProps> {
  static displayName = 'PreferencesTabItem';

  _onClick = () => {
    Actions.switchPreferencesTab(this.props.tabItem.tabId);
  };

  _onClickAccount = (event: React.MouseEvent, accountId: string) => {
    Actions.switchPreferencesTab(this.props.tabItem.tabId, { accountId });
    event.stopPropagation();
  };

  _onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      this._onClick();
    }
  };

  render() {
    const { selection, tabItem } = this.props;
    const { tabId, displayName } = tabItem;
    const classes = classNames({
      item: true,
      active: tabId === selection.tabId,
    });

    const icon = (
      <RetinaImg
        className="tab-icon"
        name={`icon-preferences-${tabId.toLowerCase().replace(' ', '-')}.png`}
        fallback="icon-preferences-general.png"
        mode={RetinaImg.Mode.ContentIsMask}
      />
    );

    const isSelected = tabId === selection.tabId;
    return (
      <div
        className={classes}
        role="tab"
        aria-selected={isSelected}
        aria-label={displayName}
        tabIndex={isSelected ? 0 : -1}
        onClick={this._onClick}
        onKeyDown={this._onKeyDown}
      >
        {icon}
        <div className="name">{displayName}</div>
      </div>
    );
  }
}

interface PreferencesTabBarProps {
  tabs: PreferencesUIStoreTab[];
  selection: {
    accountId: string;
    tabId: string;
  };
}

// Nido: the settings navigation is grouped as in the mockup (Mail / Interface / System),
// in this order. Tabs registered by other packages fall into the last group.
export const GROUPS: [string, string[]][] = [
  [
    localized('Mail'),
    [
      'General',
      'Accounts',
      'Reading',
      'Sending',
      'Signatures',
      'Templates',
      'Mail Rules',
      'Folders',
    ],
  ],
  [localized('Interface'), ['Appearance', 'Notifications', 'Shortcuts']],
  [localized('System'), ['Subscription', 'MCP', 'Advanced', 'About']],
];
export const groupOf = (tabId: string) => {
  const i = GROUPS.findIndex(([, ids]) => ids.includes(tabId));
  return i === -1 ? GROUPS.length - 1 : i;
};

class PreferencesTabsBar extends React.Component<PreferencesTabBarProps, { query: string }> {
  static displayName = 'PreferencesTabsBar';

  state = { query: '' };

  private _listRef = React.createRef<HTMLDivElement>();

  _orderedTabs() {
    const rank = (tabId: string) => {
      const group = groupOf(tabId);
      const i = GROUPS[group][1].indexOf(tabId);
      return group * 100 + (i === -1 ? 99 : i);
    };
    // Stable sort: unknown tabs keep their registration order at the end of their group.
    return [...this.props.tabs].sort((a, b) => rank(a.tabId) - rank(b.tabId));
  }

  _onKeyDown = (e: React.KeyboardEvent) => {
    const { selection } = this.props;
    const tabs = this._orderedTabs();
    const currentIdx = tabs.findIndex((t) => t.tabId === selection.tabId);

    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextIdx = (currentIdx + 1) % tabs.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      nextIdx = (currentIdx - 1 + tabs.length) % tabs.length;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = tabs.length - 1;
    } else {
      return;
    }

    e.preventDefault();
    Actions.switchPreferencesTab(tabs[nextIdx].tabId);

    // Focus the newly activated tab (works even before React re-renders tabIndex)
    const tabEls = this._listRef.current?.querySelectorAll<HTMLElement>('[role="tab"]');
    tabEls?.[nextIdx]?.focus();
  };

  renderTabs() {
    let lastGroup = -1;
    return this._orderedTabs().map((tabItem) => {
      const group = groupOf(tabItem.tabId);
      const heading =
        group !== lastGroup ? (
          <div className="preferences-tabs-group" role="presentation">
            {GROUPS[group][0]}
          </div>
        ) : null;
      lastGroup = group;
      return (
        <React.Fragment key={tabItem.tabId}>
          {heading}
          <PreferencesTabItem tabItem={tabItem} selection={this.props.selection} />
        </React.Fragment>
      );
    });
  }

  _onPickResult = (tabId: string) => {
    this.setState({ query: '' });
    Actions.switchPreferencesTab(tabId);
  };

  // The pages whose name matches, then each matching setting with the page it lives on.
  renderResults() {
    const { query } = this.state;
    const tabs = this._orderedTabs();
    const nameOf = (tabId: string) => tabs.find((t) => t.tabId === tabId)?.displayName;
    const q = fold(query.trim());
    const hits = [
      ...tabs
        .filter((t) => fold(t.displayName).includes(q))
        .map((t) => ({
          tabId: t.tabId,
          label: t.displayName,
          page: null,
        })),
      ...searchSettings(query)
        .filter((h) => nameOf(h.tabId))
        .map((h) => ({ ...h, page: nameOf(h.tabId) })),
    ];
    if (!hits.length) {
      return <div className="preferences-search-empty">{localized('No results')}</div>;
    }
    return (
      <div className="preferences-tabs" role="listbox" aria-label={localized('Search')}>
        {hits.map((h) => (
          <div
            key={`${h.tabId}:${h.label}`}
            className="item search-result"
            role="option"
            aria-selected={false}
            tabIndex={0}
            onClick={() => this._onPickResult(h.tabId)}
            onKeyDown={(e) => e.key === 'Enter' && this._onPickResult(h.tabId)}
          >
            <div className="name">{h.label}</div>
            {h.page ? <small>{h.page}</small> : null}
          </div>
        ))}
      </div>
    );
  }

  render() {
    const { query } = this.state;
    return (
      <div className="container-preference-tabs">
        {/* Nido: the title row drags the window, like the mail list header */}
        <header className="preferences-tabs-top">
          <h2>{localized('Preferences')}</h2>
        </header>
        <label className="preferences-search">
          <Search size={15} strokeWidth={1.6} aria-hidden="true" />
          <input
            type="search"
            value={query}
            placeholder={localized('Search')}
            aria-label={localized('Search')}
            onChange={(e) => this.setState({ query: e.target.value })}
            onKeyDown={(e) => e.key === 'Escape' && this.setState({ query: '' })}
          />
        </label>
        {query.trim() ? (
          this.renderResults()
        ) : (
          <div
            ref={this._listRef}
            className="preferences-tabs"
            role="tablist"
            aria-label={localized('Preferences tabs')}
            aria-orientation="vertical"
            onKeyDown={this._onKeyDown}
          >
            {this.renderTabs()}
          </div>
        )}
      </div>
    );
  }
}

export default PreferencesTabsBar;
