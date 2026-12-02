import React from 'react';
import _ from 'underscore';

import {
  localized,
  localizedReactFragment,
  Actions,
  Account,
  AccountStore,
  MailRulesStore,
  MailRulesTemplates,
} from 'mailspring-exports';

import {
  Flexbox,
  EditableList,
  RetinaImg,
  ScenarioEditor,
  NidoSelect,
} from 'mailspring-component-kit';
import { Plus, Trash2 } from 'lucide-react';

const { ActionTemplatesForAccount, ConditionTemplatesForAccount } = MailRulesTemplates;

interface PreferencesMailRulesState {
  accounts: Account[];
  currentAccount: Account;
  rules: ReturnType<typeof MailRulesStore.rulesForAccountId>;
  selectedRule?: ReturnType<typeof MailRulesStore.rulesForAccountId>[0];
  reprocessing?: ReturnType<typeof MailRulesStore.reprocessState>;
  actionTemplates: ReturnType<typeof ActionTemplatesForAccount>;
  conditionTemplates: ReturnType<typeof ConditionTemplatesForAccount>;
}

class PreferencesMailRules extends React.Component<
  Record<string, unknown>,
  PreferencesMailRulesState
> {
  static displayName = 'PreferencesMailRules';

  _unsubscribers = [];

  constructor(props) {
    super(props);
    this.state = this._getStateFromStores();
  }

  componentDidMount() {
    this._unsubscribers.push(MailRulesStore.listen(this._onRulesChanged));
  }

  componentWillUnmount() {
    this._unsubscribers.forEach((unsubscribe) => unsubscribe());
  }

  _getStateFromStores(): PreferencesMailRulesState {
    const accounts = AccountStore.accounts();

    let currentAccount = this.state ? this.state.currentAccount : null;
    if (!accounts.find((acct) => acct === currentAccount)) {
      currentAccount = accounts[0];
    }

    const rules = MailRulesStore.rulesForAccountId(currentAccount.id);
    const selectedRule =
      this.state && this.state.selectedRule
        ? rules.find((r) => r.id === this.state.selectedRule.id)
        : rules[0];

    return {
      accounts: accounts,
      currentAccount: currentAccount,
      rules: rules,
      selectedRule: selectedRule,
      reprocessing: MailRulesStore.reprocessState(),
      actionTemplates: ActionTemplatesForAccount(currentAccount),
      conditionTemplates: ConditionTemplatesForAccount(currentAccount),
    };
  }

  _onSelectAccount = (accountId: string) => {
    const currentAccount = this.state.accounts.find((acct) => acct.id === accountId);
    this.setState({ currentAccount: currentAccount }, () => {
      this.setState(this._getStateFromStores());
    });
  };

  _onReprocessRules = () => {
    const needsMessageBodies = () => {
      for (const rule of this.state.rules) {
        for (const condition of rule.conditions) {
          if (condition.templateKey === 'body') {
            return true;
          }
        }
      }
      return false;
    };

    if (needsMessageBodies()) {
      AppEnv.showErrorDialog(
        localized(
          "One or more of your mail rules requires the bodies of messages being processed. These rules can't be run on your entire mailbox."
        )
      );
      return;
    }

    if (this.state.rules.length === 0) {
      AppEnv.showErrorDialog(
        localized(
          "You haven't created any mail rules. To get started, define a new rule above and tell Mailspring how to process your inbox."
        )
      );
      return;
    }

    if (!this.state.rules.some((r) => !r.disabled)) {
      AppEnv.showErrorDialog(
        localized(
          'All of the mail rules for this account are disabled. Re-enable at least one rule before processing your inbox.'
        )
      );
      return;
    }
    Actions.startReprocessingMailRules(this.state.currentAccount.id);
  };

  _onAddRule = () => {
    Actions.addMailRule({ accountId: this.state.currentAccount.id });
  };

  _onSelectRule = (rule: ReturnType<typeof MailRulesStore.rulesForAccountId>[0]) => {
    this.setState({ selectedRule: rule });
  };

  _onReorderRule = (
    rule: ReturnType<typeof MailRulesStore.rulesForAccountId>[0],
    startIdx: number,
    endIdx: number
  ) => {
    Actions.reorderMailRule(rule.id, endIdx);
  };

  _onDeleteRule = (rule: ReturnType<typeof MailRulesStore.rulesForAccountId>[0]) => {
    Actions.deleteMailRule(rule.id);
  };

  _onRuleNameEdited = (
    newName: string,
    rule: ReturnType<typeof MailRulesStore.rulesForAccountId>[0]
  ) => {
    Actions.updateMailRule(rule.id, { name: newName });
  };

  _onRuleConditionModeEdited = (conditionMode: string) => {
    Actions.updateMailRule(this.state.selectedRule.id, { conditionMode });
  };

  _onRuleEnabled = () => {
    Actions.updateMailRule(this.state.selectedRule.id, { disabled: false, disabledReason: null });
  };

  _onRulesChanged = () => {
    const next = this._getStateFromStores();
    const nextRules = next.rules;
    const prevRules = this.state.rules ? this.state.rules : [];

    const added = _.difference(nextRules, prevRules);
    if (added.length === 1) {
      next.selectedRule = added[0];
    }

    this.setState(next);
  };

  _renderAccountPicker() {
    return (
      <NidoSelect
        id="mail-rules-account"
        label={localized('Account')}
        value={this.state.currentAccount.id}
        options={this.state.accounts.map((account) => ({
          value: account.id,
          label: account.label,
        }))}
        onChange={this._onSelectAccount}
      />
    );
  }

  _renderMailRules() {
    return (
      <div className="preferences-list-column">
        <header className="preferences-page-header">
          <h2>{localized('Mail Rules')}</h2>
          <span className="meta">
            {localized('Preferences')} · {localized('Mail')}
          </span>
        </header>
        <div className="rules-account">
          {this._renderAccountPicker()}
          <small>{localized('Rules only apply to the selected account.')}</small>
        </div>
        <EditableList
          showEditIcon
          className="rule-list"
          items={this.state.rules}
          itemContent={this._renderListItemContent}
          onCreateItem={this._onAddRule}
          onReorderItem={this._onReorderRule}
          onDeleteItem={this._onDeleteRule}
          onItemEdited={this._onRuleNameEdited}
          selected={this.state.selectedRule}
          onSelectItem={this._onSelectRule}
        />
      </div>
    );
  }

  _renderListItemContent(rule) {
    if (rule.disabled) {
      return <div className="item-rule-disabled">{rule.name}</div>;
    }
    return rule.name;
  }

  _renderBand() {
    const rule = this.state.selectedRule;
    return (
      // Nido: the band of Signatures and Templates (preferences.less .preferences-band)
      <div className="preferences-band">
        <button
          type="button"
          className="btn btn-toolbar preferences-band-new"
          onClick={this._onAddRule}
        >
          <Plus size={16} strokeWidth={1.8} aria-hidden="true" />
          {localized('Create a new Rule')}
        </button>
        <div className="preferences-band-actions">
          <button
            type="button"
            className="btn btn-toolbar"
            title={localized('Delete')}
            aria-label={localized('Delete')}
            disabled={!rule}
            onClick={() => this._onDeleteRule(rule)}
          >
            <Trash2 size={16} strokeWidth={1.6} aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  }

  _renderDetail() {
    const rule = this.state.selectedRule;
    if (!rule) {
      return (
        <div className="preferences-empty">
          {localized('Create a rule or select one to get started')}
        </div>
      );
    }
    return (
      <>
        <header className="preferences-hero">
          <h3 dir="auto">{rule.name}</h3>
          <p>{this.state.currentAccount.label}</p>
        </header>
        {this._renderDetailDisabledNotice()}
        <div className="rule-detail">
          {localizedReactFragment(
            'If %@ of the following conditions are met:',
            <NidoSelect
              label={localized('Conditions')}
              value={rule.conditionMode}
              options={[
                { value: 'any', label: localized('Any') },
                { value: 'all', label: localized('All') },
              ]}
              onChange={this._onRuleConditionModeEdited}
            />
          )}
          <ScenarioEditor
            instances={rule.conditions}
            templates={this.state.conditionTemplates}
            onChange={(conditions) => Actions.updateMailRule(rule.id, { conditions })}
            className="well well-matchers"
          />
          <span>{localized('Perform these actions:')}</span>
          <ScenarioEditor
            instances={rule.actions}
            templates={this.state.actionTemplates}
            onChange={(actions) => Actions.updateMailRule(rule.id, { actions })}
            className="well well-actions"
          />
        </div>
      </>
    );
  }

  _renderDetailDisabledNotice() {
    if (!this.state.selectedRule.disabled) return false;
    return (
      <div className="disabled-reason">
        <button className="btn" onClick={this._onRuleEnabled}>
          {localized('Enable')}
        </button>
        {localized(
          'This rule has been disabled. Make sure the actions below are valid and re-enable the rule.'
        )}
        <div>({this.state.selectedRule.disabledReason})</div>
      </div>
    );
  }

  _renderTasks() {
    return (
      <div>
        {Object.keys(this.state.reprocessing).map((accountId) => {
          const { count } = this.state.reprocessing[accountId];
          return (
            <Flexbox key={accountId} style={{ alignItems: 'baseline' }}>
              <div style={{ paddingRight: '12px' }}>
                <RetinaImg
                  name="sending-spinner.gif"
                  width={18}
                  mode={RetinaImg.Mode.ContentPreserve}
                />
              </div>
              <div>
                <strong>{AccountStore.accountForId(accountId).emailAddress}</strong>
                {` — ${Number(count).toLocaleString()} ${localized(`processed`)}`}
              </div>
              <div style={{ flex: 1 }} />
              <button
                className="btn btn-sm"
                onClick={() => Actions.stopReprocessingMailRules(accountId)}
              >
                {localized('Stop')}
              </button>
            </Flexbox>
          );
        })}
      </div>
    );
  }

  render() {
    return (
      <div className="container-mail-rules">
        <Flexbox>
          {this._renderMailRules()}
          <div className="rule-wrap">
            {this._renderBand()}
            {this._renderDetail()}
            <section>
              <div className="item">
                <div className="item-label">
                  <label>{localized('Process entire inbox')}</label>
                  <small>
                    {localized(
                      'By default, mail rules are only applied to new mail as it arrives. Applying rules to your entire inbox may take a long time and degrade performance.'
                    )}
                  </small>
                </div>
                <button
                  disabled={!!this.state.reprocessing[this.state.currentAccount.id]}
                  className="btn"
                  onClick={this._onReprocessRules}
                >
                  {localized('Process entire inbox')}
                </button>
              </div>
              {this._renderTasks()}
            </section>
          </div>
        </Flexbox>
      </div>
    );
  }
}

export default PreferencesMailRules;
