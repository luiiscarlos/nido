import {
  localized,
  AccountStore,
  Account,
  IdentityStore,
  IdentityAuthResponse,
} from 'mailspring-exports';
import { ipcRenderer } from 'electron';
import MailspringStore from 'mailspring-store';

import * as OnboardingActions from './onboarding-actions';

class OnboardingStore extends MailspringStore {
  _account: Account;
  _pageStack: string[];
  _o365SharedMailbox: boolean;
  // Nido: Preferences › Accounts runs this flow in its sheet instead of the onboarding window.
  _embedded = false;
  _firstRun = false;
  _withIdentityStep = false;
  _addedEmail: string = null;

  constructor() {
    super();

    this.listenTo(OnboardingActions.moveToPreviousPage, this._onMoveToPreviousPage);
    this.listenTo(OnboardingActions.moveToPage, this._onMoveToPage);
    this.listenTo(OnboardingActions.setAccount, this._onSetAccount);
    this.listenTo(OnboardingActions.chooseAccountProvider, this._onChooseAccountProvider);
    this.listenTo(OnboardingActions.finishAndAddAccount, this._onFinishAndAddAccount);
    this.listenTo(OnboardingActions.identityJSONReceived, this._onIdentityJSONReceived);

    const { existingAccountJSON, addingAccount, o365SharedMailbox } = AppEnv.getWindowProps();

    const hasAccounts = AccountStore.accounts().length > 0;
    const identity = IdentityStore.identity();

    this._o365SharedMailbox = !!o365SharedMailbox;
    this._account = this._newAccountFromIdentity();

    if (existingAccountJSON) {
      this._account = new Account({}).fromJSON(existingAccountJSON);
      this._pageStack = this._pageStackForExisting(this._account);
    } else if (addingAccount) {
      // Adding a new, unknown account
      this._pageStack = ['account-choose'];
    } else if (identity) {
      // Should only happen if config was edited to remove all accounts,
      // but don't want to re-login to Mailspring account. Very useful when
      // switching environments.
      this._pageStack = ['account-choose'];
    } else if (hasAccounts) {
      // Should only happen when the user has "signed out" of their Mailspring ID,
      // but already has accounts synced. Or is upgrading from a very old build.
      // We used to show "Welcome Back", but now just jump to sign in.
      this._pageStack = ['authenticate'];
    } else {
      // Standard new user onboarding flow. Nido skips Mailspring's welcome and tutorial.
      this._pageStack = ['authenticate'];
    }
  }

  _newAccountFromIdentity() {
    const identity = IdentityStore.identity();
    return new Account({
      name: identity ? `${identity.firstName || ''} ${identity.lastName || ''}` : '',
      emailAddress: identity ? identity.emailAddress : '',
      settings: {},
    });
  }

  // Used when re-adding an account after re-connecting, take the user back
  // to the best page with the most details
  _pageStackForExisting(account: Account) {
    const page = {
      gmail: 'account-settings-gmail',
      office365: 'account-settings-o365',
      outlook: 'account-settings-outlook',
    }[account.provider];
    if (page) return ['account-choose', page];
    if (account.provider === 'imap') {
      return ['account-choose', 'account-settings', 'account-settings-imap'];
    }
    return ['account-choose', 'account-settings'];
  }

  startEmbedded({
    existingAccountJSON,
    o365SharedMailbox,
    firstRun,
  }: { existingAccountJSON?: object; o365SharedMailbox?: boolean; firstRun?: boolean } = {}) {
    this._embedded = true;
    this._firstRun = !!firstRun;
    this._withIdentityStep = this._firstRun && !IdentityStore.identity();
    this._addedEmail = null;
    this._o365SharedMailbox = !!o365SharedMailbox;
    if (this._withIdentityStep) {
      this._account = this._newAccountFromIdentity();
      this._pageStack = ['authenticate'];
    } else if (existingAccountJSON) {
      this._account = new Account({}).fromJSON(existingAccountJSON);
      this._pageStack = this._pageStackForExisting(this._account);
    } else {
      this._account = this._newAccountFromIdentity();
      this._pageStack = ['account-choose'];
    }
    this.trigger();
  }

  stopEmbedded() {
    this._embedded = false;
    this._firstRun = false;
    this.trigger();
  }

  _onOnboardingComplete = () => {
    // When account JSON is received, we want to notify external services
    // that it succeeded. Unfortunately in this case we're likely to
    // close the window before those requests can be made. We add a short
    // delay here to ensure that any pending requests have a chance to
    // clear before the window closes.
    setTimeout(() => {
      ipcRenderer.send('account-setup-successful');
    }, 100);
  };

  _onChooseAccountProvider = (provider: string) => {
    const nextPage =
      provider === 'gmail'
        ? 'account-settings-gmail'
        : provider === 'office365'
          ? 'account-settings-o365'
          : provider === 'outlook'
            ? 'account-settings-outlook'
            : 'account-settings';

    // Don't carry over any type-specific account information
    this._onSetAccount(
      new Account({
        emailAddress: this._account.emailAddress,
        name: this._account.name,
        settings: {},
        provider,
      })
    );

    this._onMoveToPage(nextPage);
  };

  _onSetAccount = (acct: Account) => {
    if (!(acct instanceof Account)) {
      throw new Error('OnboardingActions.setAccount expects an Account instance.');
    }
    this._account = acct;
    this.trigger();
  };

  _onMoveToPreviousPage = () => {
    if (this._pageStack.length <= 1) return;
    this._pageStack.pop();
    this.trigger();
  };

  _onMoveToPage = (page: string) => {
    this._pageStack.push(page);
    this.trigger();
  };

  _onIdentityJSONReceived = async (json: IdentityAuthResponse) => {
    const isFirstAccount = AccountStore.accounts().length === 0;
    const emptyAccount = this._account.clone();

    if ('skipped' in json) {
      await IdentityStore.saveIdentity(null);
    } else {
      await IdentityStore.saveIdentity(json);

      emptyAccount.name = `${json.firstName || ''} ${json.lastName || ''}`;
      emptyAccount.emailAddress = json.emailAddress;
    }

    setTimeout(() => {
      if (isFirstAccount) {
        this._onSetAccount(emptyAccount);
        OnboardingActions.moveToPage('account-choose');
      } else {
        this._onOnboardingComplete();
      }
    }, 1000);
  };

  _onFinishAndAddAccount = async (account: Account) => {
    const isFirstAccount = AccountStore.accounts().length === 0;

    if (this._embedded) {
      try {
        await AccountStore.addAccount(account);
      } catch (e) {
        AppEnv.reportError(e);
        AppEnv.showErrorDialog({
          title: localized('Unable to Add Account'),
          message: localized(
            'Sorry, something went wrong when this account was added to Mailspring. If you do not see the account, try linking it again. %@',
            e.toString()
          ),
        });
        return;
      }
      this._addedEmail = account.emailAddress;
      if (isFirstAccount) {
        this._pageStack.push('initial-preferences');
      } else {
        this._embedded = false;
      }
      this.trigger();
      return;
    }

    try {
      AccountStore.addAccount(account);
    } catch (e) {
      AppEnv.reportError(e);
      AppEnv.showErrorDialog({
        title: localized('Unable to Add Account'),
        message: localized(
          'Sorry, something went wrong when this account was added to Mailspring. If you do not see the account, try linking it again. %@',
          e.toString()
        ),
      });
    }

    AppEnv.displayWindow();

    if (isFirstAccount) {
      this._onMoveToPage('initial-preferences');
    } else {
      // let them see the "success" screen for a moment
      // before the window is closed.
      setTimeout(() => {
        this._onOnboardingComplete();
      }, 2000);
    }
  };

  page() {
    return this._pageStack[this._pageStack.length - 1];
  }

  pageDepth() {
    return this._pageStack.length;
  }

  account() {
    return this._account;
  }

  embedded() {
    return this._embedded;
  }

  firstRun() {
    return this._firstRun;
  }

  withIdentityStep() {
    return this._withIdentityStep;
  }

  addedEmail() {
    return this._addedEmail;
  }

  o365SharedMailbox() {
    return this._o365SharedMailbox;
  }
}

export default new OnboardingStore();
