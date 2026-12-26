//! Todo lo propio de Gmail (endpoints, scopes y cliente de Gmail API). Nadie fuera de las entradas (`cli`, `tauri`) lo nombra.

mod api;
mod photos;
mod query;
mod sender;

pub use api::GmailBackend;
use nido_domain::error::{Error, Result};
use nido_domain::model::{AccountId, Secret};

pub const PROVIDER: &str = "gmail";
pub const AUTH_URL: &str = "https://accounts.google.com/o/oauth2/v2/auth";
pub const TOKEN_URL: &str = "https://oauth2.googleapis.com/token";
/// Leer, enviar y modificar, sin borrado permanente.
pub const SCOPE: &str = "https://www.googleapis.com/auth/gmail.modify";
/// To show the photos of the contacts. The person can say no and use everything else.
pub const CONTACTS_SCOPE: &str = "https://www.googleapis.com/auth/contacts.readonly";
/// Google solo entrega refresh token con `offline`, y al repetir el login solo con `consent`.
pub const AUTH_PARAMS: [(&str, &str); 2] = [("access_type", "offline"), ("prompt", "consent")];

/// Colours for the labels, in rows of eight: red, orange, yellow, green, turquoise, blue, purple and
/// pink, each row darker. Gmail refuses any that is not in its list, which these come from.
#[rustfmt::skip]
pub const LABEL_COLORS: [&str; 24] = [
    "#fb4c2f", "#ffad47", "#fad165", "#16a766", "#43d692", "#4a86e8", "#a479e2", "#f691b3",
    "#cc3a21", "#eaa041", "#f2c960", "#149e60", "#3dc789", "#3c78d8", "#8e63ce", "#e07798",
    "#822111", "#a46a21", "#aa8831", "#076239", "#1a764d", "#1c4587", "#41236d", "#83334c",
];

pub struct ClientCredentials {
    pub client_id: String,
    pub client_secret: Secret,
}

impl ClientCredentials {
    /// Lee el cliente OAuth de escritorio de `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET`, las mismas
    /// variables (y secretos de GitHub) con las que se incrustan en el instalador.
    pub fn from_env() -> Result<Self> {
        let var = |name: &str| {
            std::env::var(name)
                .map_err(|_| Error::Storage(format!("missing environment variable {name}")))
        };
        Ok(Self {
            client_id: var("GOOGLE_CLIENT_ID")?,
            client_secret: Secret::new(var("GOOGLE_CLIENT_SECRET")?),
        })
    }
}

pub fn account_id(email: &str) -> AccountId {
    AccountId(format!("{PROVIDER}:{}", email.to_lowercase()))
}

/// Dirección de la cuenta a la que pertenece el token.
pub async fn profile_email(access_token: &Secret) -> Result<String> {
    let profile: api::Profile = api::Api::new()?
        .get(access_token, &["profile"], &[])
        .await?;
    Ok(profile.email_address)
}
