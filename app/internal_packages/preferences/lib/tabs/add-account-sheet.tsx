import React from 'react';
import { localized, Account } from 'mailspring-exports';
import OnboardingStore from '../../../onboarding/lib/onboarding-store';
import { PageComponents } from '../../../onboarding/lib/onboarding-root';

interface AddAccountSheetState {
  page: string;
  account: Account;
}

// Nido: the onboarding pages run inside the Accounts sheet, under Mail's band, instead of
// in their own window. Two steps: the provider, then signing in (artifact «Nido · Ajustes»).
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

  render() {
    const Page = PageComponents[this.state.page];
    const choosing = this.state.page === 'account-choose';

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
              <li className={choosing ? '' : 'done'} aria-current={choosing ? 'step' : undefined}>
                {localized('Provider')}
              </li>
              <li aria-current={choosing ? undefined : 'step'}>{localized('Sign In')}</li>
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
