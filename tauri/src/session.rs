//! Sign-in and sync from the window. Assembly only: the logic lives in `auth`, `gmail` and `app`.

use std::sync::atomic::{AtomicBool, Ordering};

use nido_auth::oauth::{OAuth, OAuthAuthenticator, OAuthConfig};
use nido_auth::secrets::KeyringTokenStore;
use nido_domain::model::{Account, Secret};
use nido_domain::ports::{MessageStore, TokenStore};
use nido_gmail::{ClientCredentials, GmailBackend};
use nido_store::Store;

/// Path of the Google client JSON for development (same variable as the CLI).
const CREDENTIALS_ENV: &str = "NIDO_GOOGLE_OAUTH";
/// The client embedded at build time in installers (from the `GOOGLE_CLIENT_ID` and
/// `GOOGLE_CLIENT_SECRET` secrets; extractable, Google accepts that for desktop clients).
const EMBEDDED_ID: Option<&str> = option_env!("GOOGLE_CLIENT_ID");
const EMBEDDED_SECRET: Option<&str> = option_env!("GOOGLE_CLIENT_SECRET");

fn oauth() -> Result<OAuth, String> {
    // Installers only use the embedded client: the variable is for development.
    let credentials = match std::env::var_os(CREDENTIALS_ENV).filter(|_| cfg!(debug_assertions)) {
        Some(path) => {
            let json = std::fs::read_to_string(path)
                .map_err(|_| "no se puede leer el archivo de credenciales de Google")?;
            ClientCredentials::from_json(&json).map_err(|e| e.to_string())?
        }
        None => match (EMBEDDED_ID, EMBEDDED_SECRET) {
            (Some(id), Some(secret)) => ClientCredentials {
                client_id: id.into(),
                client_secret: Secret::new(secret),
            },
            _ => return Err("esta compilación no incluye las credenciales de Google".into()),
        },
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
    .map_err(|e| e.to_string())
}

/// Only one sign-in at a time (each one listens on its own local port for 5 minutes) and one sync
/// at a time (two would apply pages with the same cursor).
static SIGNING_IN: AtomicBool = AtomicBool::new(false);
static SYNCING: AtomicBool = AtomicBool::new(false);

static CANCEL: tokio::sync::Notify = tokio::sync::Notify::const_new();

/// Stops waiting for the browser, if a sign-in is waiting. Once the browser has answered, the
/// sign-in finishes.
pub fn cancel_login() {
    CANCEL.notify_waiters();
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
pub async fn add_account(store: &Store) -> Result<String, String> {
    let _busy = Busy::take(&SIGNING_IN).ok_or("ya hay un inicio de sesión en curso")?;
    let oauth = oauth()?;
    let login = oauth.login(|url| {
        // The URL is built by us from the provider's constants; check it anyway before handing it
        // to the system.
        if url.starts_with("https://") {
            let _ = tauri_plugin_opener::open_url(url, None::<&str>);
        }
    });
    let tokens = tokio::select! {
        result = login => result.map_err(|e| e.to_string())?,
        () = CANCEL.notified() => return Err("inicio de sesión cancelado".into()),
    };
    let email = nido_gmail::profile_email(&tokens.access)
        .await
        .map_err(|e| e.to_string())?;
    KeyringTokenStore
        .save(&nido_gmail::account_id(&email), &tokens.refresh)
        .map_err(|e| e.to_string())?;
    store
        .save_account(&account(&email))
        .map_err(|e| e.to_string())?;
    Ok(email)
}

/// Signs an account out: deletes its token and everything kept of it on this computer. Nothing
/// changes in Gmail. `shown` is the address as the sidebar shows it.
pub fn remove_account(store: &Store, shown: &str) -> Result<(), String> {
    // A running sync would write the account back.
    let _busy = Busy::take(&SYNCING).ok_or("espera a que termine la sincronización")?;
    let accounts = store.accounts().map_err(|e| e.to_string())?;
    let account = accounts
        .iter()
        .find(|a| nido_app::text::printable(&a.email) == shown)
        .ok_or("cuenta desconocida")?;
    KeyringTokenStore
        .delete(&account.id)
        .map_err(|e| e.to_string())?;
    store.remove_account(&account.id).map_err(|e| e.to_string())
}

pub type Backend = GmailBackend<OAuthAuthenticator<KeyringTokenStore>>;

fn backend(email: &str) -> Result<Backend, String> {
    GmailBackend::new(
        OAuthAuthenticator::new(oauth()?, KeyringTokenStore),
        nido_gmail::account_id(email),
    )
    .map_err(|e| e.to_string())
}

/// The backend of a connected account, by the id the window sends; unknown ids are refused.
pub fn backend_of(store: &Store, id: &str) -> Result<Backend, String> {
    let accounts = store.accounts().map_err(|e| e.to_string())?;
    let account = accounts
        .iter()
        .find(|a| a.id.0 == id)
        .ok_or("cuenta desconocida")?;
    backend(&account.email)
}

fn account(email: &str) -> Account {
    Account {
        id: nido_gmail::account_id(email),
        email: email.into(),
        provider: "gmail".into(),
    }
}

async fn sync_one(store: &Store, email: &str) -> Result<(), String> {
    nido_app::sync::sync_account(&backend(email)?, store, &account(email))
        .await
        .map(drop)
        .map_err(|e| e.to_string())
}

/// Syncs every account of the database; one failing does not stop the others.
pub async fn sync_all(store: &Store) -> Result<(), String> {
    let _busy = Busy::take(&SYNCING).ok_or("ya hay una sincronización en curso")?;
    let accounts = store.accounts().map_err(|e| e.to_string())?;
    if accounts.is_empty() {
        return Err("no hay cuentas que sincronizar".into());
    }
    let mut failed = 0;
    for account in &accounts {
        if sync_one(store, &account.email).await.is_err() {
            failed += 1;
        }
    }
    match failed {
        0 => Ok(()),
        n => Err(format!("{n} cuentas no se sincronizaron")),
    }
}
