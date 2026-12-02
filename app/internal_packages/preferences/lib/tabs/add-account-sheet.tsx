import React from 'react';
import { localized, Account } from 'mailspring-exports';
import OnboardingStore from '../../../onboarding/lib/onboarding-store';
import { PageComponents } from '../../../onboarding/lib/onboarding-root';

interface AddAccountSheetState {
  page: string;
  account: Account;
}

// Nido: the onboarding pages run inside the Accounts sheet, under Mail's band, instead of
// in their own window: the provider, then signing in (artifact «Nido · Ajustes»). The first run
// adds the Mailspring ID before and the initial preferences after.
export default class AddAccountSheet extends React.Component<
  { canCancel: boolean },
  AddAccountSheetState
> {
  static displayName = 'AddAccountSheet';

  _unsubscribe?: () => void;

  state = this._getStateFromStore();

  componentDidMount() {
    this._unsubscribe = OnboardingStore.listen(() => this.setState(this._getStateFromStore()));
  }

  componentWillUnmount() {
    if (this._unsubscribe) this._unsubscribe();
  }

  _getStateFromStore(): AddAccountSheetState {
    return { page: OnboardingStore.page(), account: OnboardingStore.account() };
  }

  _steps() {
    const steps: [string, string][] = [
      ['account-choose', localized('Provider')],
      ['sign-in', localized('Sign In')],
    ];
    if (OnboardingStore.withIdentityStep()) steps.unshift(['authenticate', 'Mailspring ID']);
    if (OnboardingStore.firstRun()) steps.push(['initial-preferences', localized('Preferences')]);
    return steps;
  }

  render() {
    const Page = PageComponents[this.state.page];
    const steps = this._steps();
    let current = steps.findIndex(([page]) => page === this.state.page);
    if (current === -1) current = steps.findIndex(([page]) => page === 'sign-in');

    return (
      <div className="account-details add-account-sheet">
        <div className="preferences-band">
          {this.props.canCancel && (
            <button
              type="button"
              className="btn btn-toolbar preferences-band-cancel"
              onClick={() => OnboardingStore.stopEmbedded()}
            >
              {localized('Cancel')}
            </button>
          )}
          <div className="preferences-band-actions">
            <ol className="add-account-steps">
              {steps.map(([page, label], idx) => (
                <li
                  key={page}
                  className={idx < current ? 'done' : ''}
                  aria-current={idx === current ? 'step' : undefined}
                >
                  {label}
                </li>
              ))}
            </ol>
          </div>
        </div>
        <div className="onboarding-embedded">
          <Page account={this.state.account} />
        </div>
      </div>
    );
  }
}
