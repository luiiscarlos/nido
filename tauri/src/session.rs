//! Sign-in and sync from the window. Assembly only: the logic lives in `auth`, `gmail` and `app`.

use std::collections::BTreeSet;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{SystemTime, UNIX_EPOCH};

use nido_auth::oauth::{OAuth, OAuthAuthenticator, OAuthConfig};
use nido_auth::secrets::KeyringTokenStore;
use nido_domain::error::{Error, Result as CoreResult};
use nido_domain::model::{
    Account, AccountId, Attachment, Change, Language, Mailbox, Message, MessageHeader, MessageKey,
    OutgoingMessage, Secret, StoredMessage, SyncCursor, SyncPage,
};
use nido_domain::ports::{
    Authenticator, MailBackend, MailDrafts, MailLabels, MailSender, MessageStore, Preferences,
    TokenStore,
};
use nido_gmail::{ClientCredentials, GmailBackend};
use nido_imap::{ImapBackend, ImapSettings, StoredPassword};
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
        optional_scopes: vec![nido_gmail::CONTACTS_SCOPE.into()],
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
    // Empty is how a preference is forgotten.
    store.set_preference(&imap_key(&account.id), "")?;
    store.remove_account(&account.id).map_err(Failure::from)
}

/// A way to connect an account, as the window shows it.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderDto {
    id: &'static str,
    name: &'static str,
    /// How a person signs in: `browser` (the provider's own page) or `password` (a form).
    kind: &'static str,
    /// The servers it is known to use, to fill the form in.
    presets: Vec<PresetDto>,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PresetDto {
    id: &'static str,
    name: &'static str,
    imap_host: &'static str,
    smtp_host: &'static str,
    smtp_port: u16,
    smtp_security: nido_imap::SmtpSecurity,
    save_sent: bool,
}

/// How the window names the provider an account is with.
pub fn provider_name(provider: &str) -> String {
    providers()
        .into_iter()
        .find(|p| p.id == provider)
        .map_or_else(|| provider.to_string(), |p| p.name.to_string())
}

pub fn providers() -> Vec<ProviderDto> {
    vec![
        ProviderDto {
            id: nido_gmail::PROVIDER,
            name: "Gmail",
            kind: "browser",
            presets: Vec::new(),
        },
        ProviderDto {
            id: nido_imap::PROVIDER,
            name: "IMAP",
            kind: "password",
            presets: nido_imap::PRESETS
                .iter()
                .map(|p| PresetDto {
                    id: p.id,
                    name: p.name,
                    imap_host: p.imap_host,
                    smtp_host: p.smtp_host,
                    smtp_port: p.smtp_port,
                    smtp_security: p.smtp_security,
                    save_sent: p.save_sent,
                })
                .collect(),
        },
    ]
}

/// Where the servers of an IMAP account are kept (not secret; its password is in the keyring).
fn imap_key(account: &AccountId) -> String {
    format!("imap.{}", account.0)
}

/// The address as a person would write it: one `@`, no controls, a length mail allows.
fn valid_email(email: &str) -> bool {
    email.len() <= 254
        && !email.chars().any(|c| c.is_control() || c.is_whitespace())
        && email
            .split_once('@')
            .is_some_and(|(user, host)| !user.is_empty() && !host.is_empty() && !host.contains('@'))
}

/// Connects an account with an IMAP server: checks the password with the server and, only if it
/// takes it, keeps the password in the keyring and the rest here. Downloads nothing: the window
/// starts a sync afterwards. Returns the account's address.
pub async fn add_imap_account(
    store: &Store,
    email: &str,
    password: String,
    settings: ImapSettings,
) -> Result<String, Failure> {
    // One at a time: two for the same address would each undo the other's work if one failed.
    let _busy = Busy::take(&SIGNING_IN).ok_or("alreadySigningIn")?;
    let email = email.trim();
    if !valid_email(email) {
        return Err("badAddress".into());
    }
    let id = nido_imap::account_id(email);
    if store.accounts()?.iter().any(|a| a.id == id) {
        return Err("accountExists".into());
    }
    let password = Secret::new(password);
    nido_imap::check_login(&settings, &password).await?;
    let json = serde_json::to_string(&settings).map_err(Failure::storage)?;
    store.set_preference(&imap_key(&id), &json)?;
    let saved = KeyringTokenStore
        .save(&id, &password)
        .and_then(|()| store.save_account(&imap_account(email)));
    if let Err(e) = saved {
        // Nothing half-done is left behind.
        let _ = KeyringTokenStore.delete(&id);
        let _ = store.set_preference(&imap_key(&id), "");
        return Err(e.into());
    }
    Ok(email.to_string())
}

fn imap_account(email: &str) -> Account {
    Account {
        id: nido_imap::account_id(email),
        email: email.into(),
        provider: nido_imap::PROVIDER.into(),
    }
}

/// The provider an account is with. Each operation goes to its crate; nothing else tells them apart.
pub enum Backend {
    Gmail(Box<GmailBackend<OAuthAuthenticator<KeyringTokenStore>>>),
    Imap(Box<ImapBackend<StoredPassword<KeyringTokenStore>>>),
}

fn imap_backend(
    store: &Store,
    account: &Account,
) -> Result<ImapBackend<StoredPassword<KeyringTokenStore>>, Failure> {
    let saved = store
        .preference(&imap_key(&account.id))?
        .filter(|s| !s.is_empty())
        .ok_or("unknownAccount")?;
    let settings: ImapSettings = serde_json::from_str(&saved).map_err(Failure::storage)?;
    ImapBackend::new(
        StoredPassword(KeyringTokenStore),
        account.id.clone(),
        settings,
    )
    .map_err(Failure::from)
}

fn backend_for(store: &Store, account: &Account) -> Result<Backend, Failure> {
    if account.provider == nido_imap::PROVIDER {
        return Ok(Backend::Imap(Box::new(imap_backend(store, account)?)));
    }
    GmailBackend::new(
        OAuthAuthenticator::new(oauth()?, KeyringTokenStore),
        nido_gmail::account_id(&account.email),
    )
    .map(|b| Backend::Gmail(Box::new(b)))
    .map_err(Failure::from)
}

/// The backend of a connected account, by the id the window sends; unknown ids are refused.
pub fn backend_of(store: &Store, id: &str) -> Result<Backend, Failure> {
    let accounts = store.accounts()?;
    let account = accounts
        .iter()
        .find(|a| a.id.0 == id)
        .ok_or("unknownAccount")?;
    backend_for(store, account)
}

macro_rules! either {
    ($self:ident, $b:ident => $call:expr) => {
        match $self {
            Backend::Gmail($b) => $call,
            Backend::Imap($b) => $call,
        }
    };
}

impl MailBackend for Backend {
    async fn list_mailboxes(&self) -> CoreResult<Vec<Mailbox>> {
        either!(self, b => b.list_mailboxes().await)
    }
    async fn sync(&self, cursor: Option<&SyncCursor>) -> CoreResult<SyncPage> {
        either!(self, b => b.sync(cursor).await)
    }
    async fn fetch_message(&self, key: &MessageKey) -> CoreResult<Message> {
        either!(self, b => b.fetch_message(key).await)
    }
    async fn fetch_original(&self, key: &MessageKey) -> CoreResult<Attachment> {
        either!(self, b => b.fetch_original(key).await)
    }
    async fn fetch_body(&self, key: &MessageKey) -> CoreResult<StoredMessage> {
        either!(self, b => b.fetch_body(key).await)
    }
    async fn fetch_attachment(&self, key: &MessageKey, index: usize) -> CoreResult<Attachment> {
        either!(self, b => b.fetch_attachment(key, index).await)
    }
    async fn modify(&self, key: &MessageKey, change: &Change) -> CoreResult<()> {
        either!(self, b => b.modify(key, change).await)
    }
    async fn trash(&self, key: &MessageKey) -> CoreResult<()> {
        either!(self, b => b.trash(key).await)
    }
    async fn search(&self, query: &str, limit: usize) -> CoreResult<Vec<MessageHeader>> {
        either!(self, b => b.search(query, limit).await)
    }
}

impl MailSender for Backend {
    async fn send(&self, message: &OutgoingMessage) -> CoreResult<()> {
        either!(self, b => b.send(message).await)
    }
}

impl MailLabels for Backend {
    async fn create_label(&self, name: &str) -> CoreResult<Mailbox> {
        match self {
            Backend::Gmail(b) => b.create_label(name).await,
            Backend::Imap(_) => Err(Error::Unsupported("labels on IMAP accounts")),
        }
    }
    async fn rename_label(&self, id: &str, name: &str) -> CoreResult<()> {
        match self {
            Backend::Gmail(b) => b.rename_label(id, name).await,
            Backend::Imap(_) => Err(Error::Unsupported("labels on IMAP accounts")),
        }
    }
    async fn delete_label(&self, id: &str) -> CoreResult<()> {
        match self {
            Backend::Gmail(b) => b.delete_label(id).await,
            Backend::Imap(_) => Err(Error::Unsupported("labels on IMAP accounts")),
        }
    }
    async fn set_label_color(&self, id: &str, color: &str) -> CoreResult<()> {
        match self {
            Backend::Gmail(b) => b.set_label_color(id, color).await,
            Backend::Imap(_) => Err(Error::Unsupported("labels on IMAP accounts")),
        }
    }
}

/// The colours its labels can have. None: the account has no labels to make or paint.
pub fn label_colors(account: &Account) -> &'static [&'static str] {
    if account.provider == nido_gmail::PROVIDER {
        &nido_gmail::LABEL_COLORS
    } else {
        &[]
    }
}

impl MailDrafts for Backend {
    async fn save_draft(&self, id: Option<&str>, message: &OutgoingMessage) -> CoreResult<String> {
        either!(self, b => b.save_draft(id, message).await)
    }
    async fn send_draft(&self, id: &str, message: &OutgoingMessage) -> CoreResult<()> {
        either!(self, b => b.send_draft(id, message).await)
    }
    async fn delete_draft(&self, id: &str) -> CoreResult<()> {
        either!(self, b => b.delete_draft(id).await)
    }
    async fn open_draft(&self, key: &MessageKey) -> CoreResult<(String, OutgoingMessage)> {
        either!(self, b => b.open_draft(key).await)
    }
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
    let backend = if account.provider == nido_imap::PROVIDER {
        // The first command signs in, which is what reaching the server means here.
        let backend = backend_for(store, account)?;
        backend.list_mailboxes().await?;
        backend
    } else {
        let authenticator = OAuthAuthenticator::new(oauth()?, KeyringTokenStore);
        // Asks Google for access before anything else; the backend then uses this token.
        authenticator.access_token(&account.id).await?;
        Backend::Gmail(Box::new(GmailBackend::new(
            authenticator,
            account.id.clone(),
        )?))
    };
    connected();
    let known = nido_app::arrivals::known(store, &account.id).unwrap_or_default();
    let synced = nido_app::sync::sync_account(&backend, store, account).await;
    let now = now();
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

/// In seconds, as every date.
pub fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs() as i64)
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
