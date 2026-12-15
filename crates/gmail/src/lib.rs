//! Todo lo propio de Gmail (endpoints, scopes y cliente de Gmail API). Nadie fuera de las entradas (`cli`, `src-tauri`) lo nombra.

use std::time::Duration;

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

const PROFILE_URL: &str = "https://gmail.googleapis.com/gmail/v1/users/me/profile";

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
    let network = |_| Error::Network("no se pudo contactar con Gmail".into());
    let response = reqwest::Client::builder()
        .https_only(true)
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(network)?
        .get(PROFILE_URL)
        .bearer_auth(access_token.expose())
        .send()
        .await
        .map_err(network)?;
    let status = response.status().as_u16();
    parse_profile(status, &response.bytes().await.map_err(network)?)
}

fn parse_profile(status: u16, body: &[u8]) -> Result<String> {
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Profile {
        email_address: String,
    }
    match status {
        200 => serde_json::from_slice::<Profile>(body)
            .map(|p| p.email_address)
            .map_err(|_| Error::Protocol("perfil de Gmail ilegible".into())),
        401 => Err(Error::InvalidCredentials),
        403 => Err(Error::Protocol(
            "Gmail denegó el acceso (403); comprueba que Gmail API está activada".into(),
        )),
        _ => Err(Error::Protocol(format!(
            "Gmail respondió con HTTP {status}"
        ))),
    }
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

    #[test]
    fn interpreta_el_perfil() {
        let ok = parse_profile(200, br#"{"emailAddress":"a@example.com","historyId":"1"}"#);
        assert_eq!(ok.unwrap(), "a@example.com");
        assert!(matches!(
            parse_profile(401, b""),
            Err(Error::InvalidCredentials)
        ));
        assert!(matches!(parse_profile(200, b"x"), Err(Error::Protocol(_))));
    }
}
