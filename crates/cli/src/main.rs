use std::process::ExitCode;

use nido_auth::oauth::{OAuth, OAuthAuthenticator, OAuthConfig};
use nido_auth::secrets::KeyringTokenStore;
use nido_domain::error::{Error, Result};
use nido_domain::ports::{Authenticator, TokenStore};

/// Ruta del JSON de Google; por defecto, dentro de la carpeta no versionada.
const CREDENTIALS_ENV: &str = "NIDO_GOOGLE_OAUTH";
const CREDENTIALS_PATH: &str = ".local/google-oauth.json";

#[tokio::main(flavor = "current_thread")]
async fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let result = match args.iter().map(String::as_str).collect::<Vec<_>>()[..] {
        ["login"] => login().await,
        _ => {
            println!("nido {}\n\nUso: nido login", env!("CARGO_PKG_VERSION"));
            return ExitCode::SUCCESS;
        }
    };
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("Error: {e}");
            ExitCode::FAILURE
        }
    }
}

fn gmail_oauth() -> Result<OAuth> {
    let path = std::env::var(CREDENTIALS_ENV).unwrap_or_else(|_| CREDENTIALS_PATH.into());
    let json = std::fs::read_to_string(&path)
        .map_err(|_| Error::Storage(format!("no se puede leer {path}")))?;
    let credentials = nido_gmail::ClientCredentials::from_json(&json)?;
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
}

async fn login() -> Result<()> {
    let oauth = gmail_oauth()?;
    let tokens = oauth
        .login(|url| println!("Abre esta dirección en el navegador:\n\n{url}\n"))
        .await?;
    let email = nido_gmail::profile_email(&tokens.access).await?;
    let account = nido_gmail::account_id(&email);
    KeyringTokenStore.save(&account, &tokens.refresh)?;

    // Comprueba que la sesión guardada sirve de verdad para renovar el acceso.
    OAuthAuthenticator::new(oauth, KeyringTokenStore)
        .access_token(&account)
        .await?;
    println!("Sesión iniciada y guardada: {email}");
    Ok(())
}
