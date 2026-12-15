//! Todo lo propio de Gmail (endpoints, scopes y cliente de Gmail API). Nadie fuera de las entradas (`cli`, `src-tauri`) lo nombra.

mod api;

pub use api::GmailBackend;
use nido_domain::error::{Error, Result};
use nido_domain::model::{AccountId, Secret};
use serde::Deserialize;

pub const PROVIDER: &str = "gmail";
pub const AUTH_URL: &str = "https://accounts.google.com/o/oauth2/v2/auth";
pub const TOKEN_URL: &str = "https://oauth2.googleapis.com/token";
/// Leer, enviar y modificar, sin borrado permanente.
pub const SCOPE: &str = "https://www.googleapis.com/auth/gmail.modify";
/// Google solo entrega refresh token con `offline`, y al repetir el login solo con `consent`.
pub const AUTH_PARAMS: [(&str, &str); 2] = [("access_type", "offline"), ("prompt", "consent")];

pub struct ClientCredentials {
    pub client_id: String,
    pub client_secret: Secret,
}

impl ClientCredentials {
    /// Lee el JSON que descarga Google Cloud para un cliente de «Aplicación de escritorio».
    pub fn from_json(json: &str) -> Result<Self> {
        #[derive(Deserialize)]
        struct File {
            installed: Installed,
        }
        #[derive(Deserialize)]
        struct Installed {
            client_id: String,
            client_secret: String,
        }
        // Sin el error original: podría citar el contenido del archivo.
        let file: File = serde_json::from_str(json).map_err(|_| {
            Error::Protocol("el JSON de Google no es de una aplicación de escritorio".into())
        })?;
        Ok(Self {
            client_id: file.installed.client_id,
            client_secret: Secret::new(file.installed.client_secret),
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lee_las_credenciales_de_escritorio() {
        let json = r#"{"installed":{"client_id":"id","client_secret":"s","auth_uri":"x"}}"#;
        let c = ClientCredentials::from_json(json).unwrap();
        assert_eq!(
            (c.client_id.as_str(), c.client_secret.expose()),
            ("id", "s")
        );
        assert!(ClientCredentials::from_json(r#"{"web":{"client_id":"id"}}"#).is_err());
    }
}
