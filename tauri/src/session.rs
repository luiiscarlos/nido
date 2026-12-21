//! Sign-in and sync from the window. Assembly only: the logic lives in `auth`, `gmail` and `app`.

use std::collections::BTreeSet;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{SystemTime, UNIX_EPOCH};

use nido_auth::oauth::{OAuth, OAuthAuthenticator, OAuthConfig};
use nido_auth::secrets::KeyringTokenStore;
use nido_domain::model::{Account, AccountId, Language, MessageHeader, Secret};
use nido_domain::ports::{Authenticator, MessageStore, TokenStore};
use nido_gmail::{ClientCredentials, GmailBackend};
use nido_store::Store;
use tokio::task::JoinSet;

use crate::failure::Failure;
use crate::outbox::DELIVERING;

/// The client embedded at build time (from the `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`
/// variables, or the secrets of the same name in CI; extractable, Google accepts that for desktop
/// clients). In development, set them before `npm run tauri -- dev`.
const EMBEDDED_ID: Option<&str> = option_env!("GOOGLE_CLIENT_ID");
const EMBEDDED_SECRET: Option<&str> = option_env!("GOOGLE_CLIENT_SECRET");

fn oauth() -> Result<OAuth, Failure> {
    let credentials = match (EMBEDDED_ID, EMBEDDED_SECRET) {
        (Some(id), Some(secret)) => ClientCredentials {
            client_id: id.into(),
            client_secret: Secret::new(secret),
        },
        _ => return Err("noGoogleClient".into()),
    };
    OAuth::new(OAuthConfig {
        client_id: credentials.client_id,
        client_secret: Some(credentials.client_secret),
        auth_url: nido_gmail::AUTH_URL.into(),
        token_url: nido_gmail::TOKEN_URL.into(),
        scopes: vec![nido_gmail::SCOPE.into()],
        auth_params: nido_gmail::AUTH_PARAMS
            .map(|(k, v)| (k.into(), v.into()))
            .into(),
    })
    .map_err(Failure::from)
}

/// Only one sign-in at a time (each one listens on its own local port for 5 minutes).
static SIGNING_IN: AtomicBool = AtomicBool::new(false);

/// The accounts being synced or removed. One sync at a time for each: two would apply pages with
/// the same cursor.
static CLAIMED: Mutex<BTreeSet<String>> = Mutex::new(BTreeSet::new());

fn claimed() -> MutexGuard<'static, BTreeSet<String>> {
    CLAIMED.lock().unwrap_or_else(|e| e.into_inner())
}

/// Holds an account until dropped. Dropping it locks `CLAIMED`: never with `claimed()` still held.
struct Claim(String);
impl Claim {
    fn take(claimed: &mut BTreeSet<String>, account: &AccountId) -> Option<Self> {
        claimed
            .insert(account.0.clone())
            .then(|| Self(account.0.clone()))
    }
}
impl Drop for Claim {
    fn drop(&mut self) {
        claimed().remove(&self.0);
    }
}

static CANCEL: tokio::sync::Notify = tokio::sync::Notify::const_new();

/// Stops waiting for the browser, if a sign-in is waiting. Once the browser has answered, the
/// sign-in finishes.
pub fn cancel_login() {
    CANCEL.notify_waiters();
}

static STOP_SYNC: tokio::sync::Notify = tokio::sync::Notify::const_new();

/// Stops every running sync, if any. The pages already saved stay and the next sync goes on from there.
pub fn stop_sync() {
    STOP_SYNC.notify_waiters();
}

/// Holds a flag until dropped.
struct Busy(&'static AtomicBool);
impl Busy {
    fn take(flag: &'static AtomicBool) -> Option<Self> {
        (!flag.swap(true, Ordering::Acquire)).then_some(Self(flag))
    }
}
impl Drop for Busy {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

/// Signs in with Gmail in the system browser, keeps the refresh token in the keyring and saves the
/// account. Downloads nothing: the window starts a sync afterwards, which can take hours the first
/// time. Returns the account's address.
pub async fn add_account(store: &Store, language: Language) -> Result<String, Failure> {
    let _busy = Busy::take(&SIGNING_IN).ok_or("alreadySigningIn")?;
    let oauth = oauth()?;
    let login = oauth.login(language, |url| {
        // The URL is built by us from the provider's constants; check it anyway before handing it
        // to the system.
        if url.starts_with("https://") {
            let _ = tauri_plugin_opener::open_url(url, None::<&str>);
        }
    });
    let tokens = tokio::select! {
        result = login => result?,
        () = CANCEL.notified() => return Err("signInCancelled".into()),
    };
    let email = nido_gmail::profile_email(&tokens.access).await?;
    KeyringTokenStore.save(&nido_gmail::account_id(&email), &tokens.refresh)?;
    store.save_account(&account(&email))?;
    Ok(email)
}

/// Signs an account out: deletes its token and everything kept of it on this computer. Nothing
/// changes in Gmail. `shown` is the address as the sidebar shows it.
pub fn remove_account(store: &Store, shown: &str) -> Result<(), Failure> {
    let accounts = store.accounts()?;
    let account = accounts
        .iter()
        .find(|a| nido_app::text::printable(&a.email) == shown)
        .ok_or("unknownAccount")?;
    // A running sync would write the account back.
    let _claim = Claim::take(&mut claimed(), &account.id).ok_or("syncRunning")?;
    // Nor while its mail is going out.
    let _sending = DELIVERING.try_lock().map_err(|_| "sendingNow")?;
    KeyringTokenStore.delete(&account.id)?;
    store.remove_account(&account.id).map_err(Failure::from)
}

pub type Backend = GmailBackend<OAuthAuthenticator<KeyringTokenStore>>;

fn backend(email: &str) -> Result<Backend, Failure> {
    GmailBackend::new(
        OAuthAuthenticator::new(oauth()?, KeyringTokenStore),
        nido_gmail::account_id(email),
    )
    .map_err(Failure::from)
}

/// The backend of a connected account, by the id the window sends; unknown ids are refused.
pub fn backend_of(store: &Store, id: &str) -> Result<Backend, Failure> {
    let accounts = store.accounts()?;
    let account = accounts
        .iter()
        .find(|a| a.id.0 == id)
        .ok_or("unknownAccount")?;
    backend(&account.email)
}

fn account(email: &str) -> Account {
    Account {
        id: nido_gmail::account_id(email),
        email: email.into(),
        provider: "gmail".into(),
    }
}

async fn sync_one(
    store: &Store,
    account: &Account,
    connected: &(dyn Fn() + Send + Sync),
    arrived: &(dyn Fn(&[MessageHeader]) + Send + Sync),
) -> Result<(), Failure> {
    let authenticator = OAuthAuthenticator::new(oauth()?, KeyringTokenStore);
    // Asks Google for access before anything else; the backend then uses this token.
    authenticator.access_token(&account.id).await?;
    connected();
    let backend = GmailBackend::new(authenticator, account.id.clone())?;
    let known = nido_app::arrivals::known(store, &account.id).unwrap_or_default();
    let synced = nido_app::sync::sync_account(&backend, store, account).await;
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs() as i64);
    // Also if it failed halfway: the next sync would not see them as new. Best effort: without a
    // notice, the mail is in the list all the same.
    if let Some(Ok(new)) =
        known.map(|known| nido_app::arrivals::arrivals(store, account, &known, now))
    {
        arrived(&new);
    }
    synced?;
    // Best effort: what is left is tried again on the next sync.
    let _ = nido_app::actions::archive_muted(&backend, store, &account.id).await;
    // Best effort: the mail is already here, and a body that is missing downloads when opened.
    let _ = nido_app::prefetch::prefetch_recent(&backend, store, &account.id).await;
    Ok(())
}

/// The accounts no one else is syncing or removing, claimed. Listed with the claims locked: an
/// account being removed is either still claimed or already gone, never written back.
fn claim_free(store: &Store) -> Result<Vec<(Account, Claim)>, Failure> {
    let mut claimed = claimed();
    let accounts = store.accounts()?;
    if accounts.is_empty() {
        return Err("noAccounts".into());
    }
    Ok(accounts
        .into_iter()
        .filter_map(|a| Claim::take(&mut claimed, &a.id).map(|claim| (a, claim)))
        .collect())
}

/// Syncs every account at once, so a long first download holds back no other, and keeps their
/// recent bodies. An account already syncing is left to the sync that has it. One account failing
/// does not stop the others. `connected` is called for each account that gets through to the server,
/// and `arrived` with the new mail of each one.
/// `false`: `stop_sync` cut it short.
pub async fn sync_all(
    store: &Arc<Store>,
    connected: impl Fn() + Send + Sync + 'static,
    arrived: impl Fn(&[MessageHeader]) + Send + Sync + 'static,
) -> Result<bool, Failure> {
    let (connected, arrived) = (Arc::new(connected), Arc::new(arrived));
    let mut stop = std::pin::pin!(STOP_SYNC.notified());
    let mut tasks = JoinSet::new();
    for (account, claim) in claim_free(store)? {
        let (store, connected, arrived) = (store.clone(), connected.clone(), arrived.clone());
        tasks.spawn(async move {
            // Held by the task itself: released only once it has really stopped.
            let _claim = claim;
            sync_one(&store, &account, &*connected, &*arrived).await
        });
    }
    let mut failed = 0;
    loop {
        tokio::select! {
            done = tasks.join_next() => match done {
                None => break,
                Some(Ok(Ok(()))) => {}
                Some(_) => failed += 1,
            },
            () = &mut stop => {
                // Safe to cut: each page is saved with its cursor in one blocking transaction.
                tasks.shutdown().await;
                return Ok(false);
            }
        }
    }
    match failed {
        0 => Ok(true),
        n => Err(Failure::with("notSynced", n)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_account_is_claimed_once_without_holding_back_the_others() {
        let (a, b) = (AccountId("test-a".into()), AccountId("test-b".into()));
        let first = Claim::take(&mut claimed(), &a);
        assert!(first.is_some());
        let second = Claim::take(&mut claimed(), &a);
        assert!(second.is_none());
        let other = Claim::take(&mut claimed(), &b);
        assert!(other.is_some());
        drop(first);
        let again = Claim::take(&mut claimed(), &a);
        assert!(again.is_some());
    }
}
