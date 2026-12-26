//! Everything specific to accounts with an IMAP server and an SMTP server. Nobody outside the
//! entries (`cli`, `tauri`) names it.

mod backend;
mod conn;
mod cursor;
mod ids;
mod ranges;
mod settings;
mod smtp;
mod utf7;

pub use backend::ImapBackend;
pub use settings::{ImapSettings, PRESETS, Preset, SmtpSecurity};

use nido_domain::error::{Error, Result};
use nido_domain::model::{AccountId, Secret};
use nido_domain::ports::{Authenticator, TokenStore};

pub const PROVIDER: &str = "imap";

pub fn account_id(email: &str) -> AccountId {
    AccountId(format!("{PROVIDER}:{}", email.to_lowercase()))
}

/// The password, from the system's store. It is what an access token is for the other providers.
pub struct StoredPassword<S>(pub S);

impl<S: TokenStore + Send + Sync> Authenticator for StoredPassword<S> {
    async fn access_token(&self, account: &AccountId) -> Result<Secret> {
        self.0.load(account)?.ok_or(Error::NoSession)
    }
}

/// Checks that the servers take the password, before anything is saved. Opens and closes a
/// connection to the IMAP server; the SMTP one is only tried when something is sent.
pub async fn check_login(settings: &ImapSettings, password: &Secret) -> Result<()> {
    settings.check()?;
    let session = conn::open(
        &settings.imap_host,
        settings.imap_port,
        &settings.username,
        password.expose(),
    )
    .await?;
    drop(session);
    Ok(())
}
