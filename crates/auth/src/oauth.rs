//! OAuth 2.0 para aplicaciones de escritorio: PKCE y redirección a `127.0.0.1`.
//! No conoce a ningún proveedor; todo lo específico llega en [`OAuthConfig`].

use std::collections::HashMap;
use std::pin::Pin;
use std::time::{Duration, Instant};

use nido_domain::error::{Error, Result};
use nido_domain::model::{AccountId, Language, Secret};
use nido_domain::ports::{Authenticator, TokenStore};
use oauth2::basic::{
    BasicClient, BasicErrorResponse, BasicErrorResponseType, BasicRequestTokenError,
    BasicTokenResponse,
};
use oauth2::{
    AsyncHttpClient, AuthType, AuthUrl, AuthorizationCode, ClientId, ClientSecret, CsrfToken,
    EndpointNotSet, EndpointSet, HttpRequest, HttpResponse, PkceCodeChallenge, RedirectUrl,
    RefreshToken, Scope, TokenResponse, TokenUrl,
};
use reqwest::{Url, redirect};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::Mutex;
use tokio::time::timeout;

const LOGIN_TIMEOUT: Duration = Duration::from_secs(300);
const HTTP_TIMEOUT: Duration = Duration::from_secs(30);
/// Los navegadores abren conexiones de reserva sin enviar nada; no deben bloquear a la buena.
const CALLBACK_READ_TIMEOUT: Duration = Duration::from_secs(2);
const MAX_CALLBACK_BYTES: usize = 8 * 1024;
/// Margen para no entregar un token que caduque a mitad de una petición, contando los
/// reintentos del proveedor (algo más de un minuto en Gmail).
const EXPIRY_MARGIN: Duration = Duration::from_secs(180);

pub struct OAuthConfig {
    pub client_id: String,
    pub client_secret: Option<Secret>,
    pub auth_url: String,
    pub token_url: String,
    pub scopes: Vec<String>,
    /// Asked for too, but the person can refuse them.
    pub optional_scopes: Vec<String>,
    /// Parámetros extra de la URL de autorización que pida el proveedor.
    pub auth_params: Vec<(String, String)>,
}

pub struct Tokens {
    pub access: Secret,
    pub refresh: Secret,
}

type Client = BasicClient<EndpointSet, EndpointNotSet, EndpointNotSet, EndpointNotSet, EndpointSet>;

pub struct OAuth {
    client: Client,
    http: Http,
    scopes: Vec<String>,
    optional_scopes: Vec<String>,
    auth_params: Vec<(String, String)>,
}

impl OAuth {
    pub fn new(config: OAuthConfig) -> Result<Self> {
        // Sin redirecciones: el servidor de tokens no debe poder reenviar el secreto a otro sitio.
        let http = reqwest::Client::builder()
            .https_only(true)
            .redirect(redirect::Policy::none())
            .timeout(HTTP_TIMEOUT)
            .build()
            .map_err(|_| Error::Network("cannot set up the HTTPS client".into()))?;
        Self::with_http(config, http)
    }

    fn with_http(config: OAuthConfig, http: reqwest::Client) -> Result<Self> {
        let bad_url = |_| Error::Protocol("bad OAuth URL".into());
        let mut client = BasicClient::new(ClientId::new(config.client_id))
            .set_auth_uri(AuthUrl::new(config.auth_url).map_err(bad_url)?)
            .set_token_uri(TokenUrl::new(config.token_url).map_err(bad_url)?)
            .set_auth_type(AuthType::RequestBody);
        if let Some(secret) = config.client_secret {
            client = client.set_client_secret(ClientSecret::new(secret.expose().into()));
        }
        Ok(Self {
            client,
            http: Http(http),
            scopes: config.scopes,
            optional_scopes: config.optional_scopes,
            auth_params: config.auth_params,
        })
    }

    /// Inicio de sesión completo. `show_url` recibe la dirección que el usuario debe abrir.
    /// `language`: the one of the page the browser ends on.
    pub async fn login(&self, language: Language, show_url: impl FnOnce(&str)) -> Result<Tokens> {
        let local_error = |_| Error::Network("cannot open the local port".into());
        let listener = TcpListener::bind(("127.0.0.1", 0))
            .await
            .map_err(local_error)?;
        let port = listener.local_addr().map_err(local_error)?.port();
        let client = self.client.clone().set_redirect_uri(
            RedirectUrl::new(format!("http://127.0.0.1:{port}/"))
                .map_err(|_| Error::Protocol("invalid redirect URL".into()))?,
        );

        let (challenge, verifier) = PkceCodeChallenge::new_random_sha256();
        let mut request = client
            .authorize_url(CsrfToken::new_random)
            .add_scopes(self.scopes.iter().cloned().map(Scope::new))
            .add_scopes(self.optional_scopes.iter().cloned().map(Scope::new))
            .set_pkce_challenge(challenge);
        for (name, value) in &self.auth_params {
            request = request.add_extra_param(name.clone(), value.clone());
        }
        let (url, state) = request.url();
        show_url(url.as_str());

        let code = timeout(
            LOGIN_TIMEOUT,
            wait_for_code(&listener, state.secret(), language),
        )
        .await
        .map_err(|_| Error::LoginNotCompleted)??;

        let response = client
            .exchange_code(AuthorizationCode::new(code))
            .set_pkce_verifier(verifier)
            .request_async(&self.http)
            .await
            .map_err(token_error)?;

        // El usuario puede desmarcar permisos en la pantalla de consentimiento.
        if let Some(granted) = response.scopes()
            && !self
                .scopes
                .iter()
                .all(|wanted| granted.iter().any(|g| g.as_str() == wanted))
        {
            return Err(Error::LoginNotCompleted);
        }
        let refresh = response
            .refresh_token()
            .ok_or_else(|| Error::Protocol("the server gave no refresh token".into()))?;
        Ok(Tokens {
            access: Secret::new(response.access_token().secret()),
            refresh: Secret::new(refresh.secret()),
        })
    }

    async fn refresh(&self, refresh: &Secret) -> Result<BasicTokenResponse> {
        self.client
            .exchange_refresh_token(&RefreshToken::new(refresh.expose().into()))
            .request_async(&self.http)
            .await
            .map_err(token_error)
    }
}

/// [`Authenticator`] que renueva el access token con el refresh token guardado.
pub struct OAuthAuthenticator<S> {
    oauth: OAuth,
    store: S,
    /// Los access tokens solo viven en memoria.
    cache: Mutex<HashMap<AccountId, (Secret, Instant)>>,
}

impl<S> OAuthAuthenticator<S> {
    pub fn new(oauth: OAuth, store: S) -> Self {
        Self {
            oauth,
            store,
            cache: Mutex::default(),
        }
    }
}

impl<S: TokenStore + Send + Sync> Authenticator for OAuthAuthenticator<S> {
    async fn access_token(&self, account: &AccountId) -> Result<Secret> {
        // El candado se mantiene durante la renovación para no renovar dos veces a la vez.
        let mut cache = self.cache.lock().await;
        if let Some((token, expires)) = cache.get(account)
            && Instant::now() + EXPIRY_MARGIN < *expires
        {
            return Ok(token.clone());
        }
        let refresh = self.store.load(account)?.ok_or(Error::NoSession)?;
        let response = self.oauth.refresh(&refresh).await?;
        let token = Secret::new(response.access_token().secret());
        let expires = Instant::now() + response.expires_in().unwrap_or_default();
        cache.insert(account.clone(), (token.clone(), expires));
        // Algunos proveedores cambian el refresh token en cada renovación. Se guarda después de
        // la caché: si falla, se avisa, pero el access token obtenido no se pierde.
        if let Some(new) = response.refresh_token() {
            self.store.save(account, &Secret::new(new.secret()))?;
        }
        Ok(token)
    }
}

struct Http(reqwest::Client);

type HttpResult = std::result::Result<HttpResponse, reqwest::Error>;

impl<'c> AsyncHttpClient<'c> for Http {
    type Error = reqwest::Error;
    type Future = Pin<Box<dyn Future<Output = HttpResult> + Send + 'c>>;

    fn call(&'c self, request: HttpRequest) -> Self::Future {
        Box::pin(async move {
            let (parts, body) = request.into_parts();
            let response = self
                .0
                .request(parts.method, parts.uri.to_string())
                .headers(parts.headers)
                .body(body)
                .send()
                .await?;
            let (status, headers) = (response.status(), response.headers().clone());
            let mut out = HttpResponse::new(response.bytes().await?.to_vec());
            *out.status_mut() = status;
            *out.headers_mut() = headers;
            Ok(out)
        })
    }
}

/// Solo textos fijos: la respuesta del servidor puede contener tokens.
fn token_error(e: BasicRequestTokenError<reqwest::Error>) -> Error {
    use oauth2::RequestTokenError as E;
    match e {
        E::ServerResponse(r) if is_invalid_grant(&r) => Error::InvalidCredentials,
        E::ServerResponse(_) => Error::Protocol("the server refused the token request".into()),
        E::Request(_) => Error::Network("cannot reach the token server".into()),
        _ => Error::Protocol("unreadable token response".into()),
    }
}

fn is_invalid_grant(r: &BasicErrorResponse) -> bool {
    matches!(r.error(), BasicErrorResponseType::InvalidGrant)
}

/// Espera la redirección del navegador. Ignora cualquier petición sin el `state` correcto:
/// otro programa o una web abierta también pueden llamar a este puerto.
async fn wait_for_code(listener: &TcpListener, state: &str, language: Language) -> Result<String> {
    loop {
        let Ok((mut stream, _)) = listener.accept().await else {
            continue;
        };
        let target = timeout(CALLBACK_READ_TIMEOUT, read_target(&mut stream)).await;
        let outcome = target
            .ok()
            .flatten()
            .and_then(|t| parse_callback(&t, state));
        let status = if outcome.is_some() {
            "200 OK"
        } else {
            "404 Not Found"
        };
        let text = match (&outcome, language) {
            (Some(Ok(_)), Language::Spanish) => {
                "Listo. Ya puedes cerrar esta ventana y volver a Nido."
            }
            (Some(Ok(_)), Language::English) => {
                "Done. You can close this window and go back to Nido."
            }
            (Some(Err(_)), Language::Spanish) => {
                "No se ha iniciado sesión. Puedes cerrar esta ventana."
            }
            (Some(Err(_)), Language::English) => {
                "You are not signed in. You can close this window."
            }
            (None, Language::Spanish) => "No encontrado.",
            (None, Language::English) => "Not found.",
        };
        let reply = format!(
            "HTTP/1.1 {status}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: {}\r\n\
             Cache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n{text}",
            text.len()
        );
        // La respuesta es cortesía: si el navegador ya cerró, el código sigue siendo válido.
        let _ = timeout(CALLBACK_READ_TIMEOUT, stream.write_all(reply.as_bytes())).await;
        if let Some(result) = outcome {
            return result;
        }
    }
}

/// Lee la cabecera de la petición y devuelve su destino (`/?code=…`).
async fn read_target(stream: &mut TcpStream) -> Option<String> {
    let mut data = Vec::new();
    let mut chunk = [0; 1024];
    while !data.windows(4).any(|w| w == b"\r\n\r\n") {
        let n = stream.read(&mut chunk).await.ok()?;
        if n == 0 || data.len() + n > MAX_CALLBACK_BYTES {
            return None;
        }
        data.extend_from_slice(&chunk[..n]);
    }
    let mut parts = std::str::from_utf8(&data).ok()?.split(' ');
    (parts.next()? == "GET").then_some(parts.next()?.to_owned())
}

/// `None` si la petición no es la redirección esperada.
fn parse_callback(target: &str, state: &str) -> Option<Result<String>> {
    let url = Url::parse("http://127.0.0.1").ok()?.join(target).ok()?;
    let get = |name: &str| {
        url.query_pairs()
            .find(|(k, _)| k == name)
            .map(|(_, v)| v.into_owned())
    };
    if url.path() != "/" || get("state")? != state {
        return None;
    }
    if get("error").is_some() {
        return Some(Err(Error::LoginNotCompleted));
    }
    get("code").map(Ok)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex as StdMutex};

    #[derive(Default)]
    struct MemoryStore(StdMutex<HashMap<AccountId, Secret>>);

    impl TokenStore for MemoryStore {
        fn load(&self, account: &AccountId) -> Result<Option<Secret>> {
            Ok(self.0.lock().unwrap().get(account).cloned())
        }
        fn save(&self, account: &AccountId, token: &Secret) -> Result<()> {
            self.0
                .lock()
                .unwrap()
                .insert(account.clone(), token.clone());
            Ok(())
        }
        fn delete(&self, account: &AccountId) -> Result<()> {
            self.0.lock().unwrap().remove(account);
            Ok(())
        }
    }

    /// Servidor de tokens local que siempre responde lo mismo y guarda lo que recibe.
    async fn token_server(status: u16, body: &'static str) -> (OAuth, Arc<StdMutex<Vec<String>>>) {
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let seen = Arc::new(StdMutex::new(Vec::new()));
        let log = seen.clone();
        tokio::spawn(async move {
            loop {
                let (mut stream, _) = listener.accept().await.unwrap();
                let mut data = Vec::new();
                let mut chunk = [0; 4096];
                // El formulario llega tras la cabecera y siempre incluye `client_id`.
                while !String::from_utf8_lossy(&data).contains("client_id=") {
                    let n = stream.read(&mut chunk).await.unwrap();
                    assert_ne!(n, 0);
                    data.extend_from_slice(&chunk[..n]);
                }
                log.lock().unwrap().push(String::from_utf8(data).unwrap());
                let reply = format!(
                    "HTTP/1.1 {status} X\r\nContent-Type: application/json\r\n\
                     Content-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                stream.write_all(reply.as_bytes()).await.unwrap();
            }
        });
        let config = OAuthConfig {
            client_id: "cliente".into(),
            client_secret: Some(Secret::new("secreto")),
            auth_url: "https://example.com/auth".into(),
            token_url: format!("http://127.0.0.1:{port}/token"),
            scopes: vec!["correo".into()],
            optional_scopes: vec!["contactos".into()],
            auth_params: vec![("access_type".into(), "offline".into())],
        };
        let oauth = OAuth::with_http(config, reqwest::Client::new()).unwrap();
        (oauth, seen)
    }

    /// Hace de navegador: llama a la redirección con `query`, donde `STATE` es el `state` real.
    fn browser(queries: &'static [&'static str]) -> impl FnOnce(&str) {
        move |url| {
            let url = Url::parse(url).unwrap();
            let params: HashMap<_, _> = url.query_pairs().into_owned().collect();
            assert_eq!(params["code_challenge_method"], "S256");
            assert_eq!(params["access_type"], "offline");
            assert_eq!(params["scope"], "correo contactos");
            let addr = Url::parse(&params["redirect_uri"]).unwrap();
            let port = addr.port().unwrap();
            let state = params["state"].clone();
            tokio::spawn(async move {
                for query in queries {
                    let query = query.replace("STATE", &state);
                    let mut s = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
                    let req = format!("GET /?{query} HTTP/1.1\r\nHost: x\r\n\r\n");
                    s.write_all(req.as_bytes()).await.unwrap();
                    let _ = s.read_to_end(&mut Vec::new()).await;
                }
            });
        }
    }

    const OK: &str = r#"{"access_token":"acceso","token_type":"Bearer","expires_in":3600,
        "refresh_token":"renovar","scope":"correo"}"#;

    #[tokio::test]
    async fn login_completo_ignora_estados_ajenos() {
        let (oauth, seen) = token_server(200, OK).await;
        let visit = browser(&["code=robado&state=otro", "code=bueno&state=STATE"]);
        let tokens = oauth.login(Language::Spanish, visit).await.unwrap();
        assert_eq!(tokens.access.expose(), "acceso");
        assert_eq!(tokens.refresh.expose(), "renovar");
        let seen = seen.lock().unwrap();
        assert_eq!(seen.len(), 1);
        assert!(seen[0].contains("code=bueno") && seen[0].contains("code_verifier="));
    }

    #[tokio::test]
    async fn login_rechazado_por_el_usuario() {
        let (oauth, seen) = token_server(200, OK).await;
        let result = oauth
            .login(
                Language::Spanish,
                browser(&["error=access_denied&state=STATE"]),
            )
            .await;
        assert!(matches!(result, Err(Error::LoginNotCompleted)));
        assert!(seen.lock().unwrap().is_empty());
    }

    #[tokio::test]
    async fn login_sin_el_permiso_pedido() {
        let body =
            r#"{"access_token":"a","token_type":"Bearer","refresh_token":"r","scope":"otro"}"#;
        let (oauth, _) = token_server(200, body).await;
        let result = oauth
            .login(Language::Spanish, browser(&["code=c&state=STATE"]))
            .await;
        assert!(matches!(result, Err(Error::LoginNotCompleted)));
    }

    #[tokio::test]
    async fn renueva_una_vez_y_guarda_el_refresh_token_nuevo() {
        let (oauth, seen) = token_server(200, OK).await;
        let id = AccountId("a".into());
        let store = MemoryStore::default();
        store.save(&id, &Secret::new("viejo")).unwrap();
        let auth = OAuthAuthenticator::new(oauth, store);
        for _ in 0..2 {
            assert_eq!(auth.access_token(&id).await.unwrap().expose(), "acceso");
        }
        assert_eq!(seen.lock().unwrap().len(), 1);
        assert!(seen.lock().unwrap()[0].contains("refresh_token=viejo"));
        assert_eq!(auth.store.load(&id).unwrap().unwrap().expose(), "renovar");
    }

    #[tokio::test]
    async fn si_falla_el_guardado_no_se_pierde_el_acceso() {
        struct ReadOnly;
        impl TokenStore for ReadOnly {
            fn load(&self, _: &AccountId) -> Result<Option<Secret>> {
                Ok(Some(Secret::new("viejo")))
            }
            fn save(&self, _: &AccountId, _: &Secret) -> Result<()> {
                Err(Error::Storage("bloqueado".into()))
            }
            fn delete(&self, _: &AccountId) -> Result<()> {
                Ok(())
            }
        }
        let (oauth, seen) = token_server(200, OK).await;
        let id = AccountId("a".into());
        let auth = OAuthAuthenticator::new(oauth, ReadOnly);
        assert!(matches!(
            auth.access_token(&id).await,
            Err(Error::Storage(_))
        ));
        assert_eq!(auth.access_token(&id).await.unwrap().expose(), "acceso");
        assert_eq!(seen.lock().unwrap().len(), 1);
    }

    #[tokio::test]
    async fn sesion_revocada_o_inexistente_pide_volver_a_entrar() {
        let (oauth, _) = token_server(400, r#"{"error":"invalid_grant"}"#).await;
        let id = AccountId("a".into());
        let auth = OAuthAuthenticator::new(oauth, MemoryStore::default());
        let missing = auth.access_token(&id).await;
        assert!(matches!(missing, Err(Error::NoSession)));
        auth.store.save(&id, &Secret::new("viejo")).unwrap();
        let revoked = auth.access_token(&id).await;
        assert!(matches!(revoked, Err(Error::InvalidCredentials)));
    }

    #[tokio::test]
    async fn una_respuesta_ilegible_no_filtra_su_contenido() {
        let (oauth, _) = token_server(200, r#"{"access_token":"token-real"}"#).await;
        let e = oauth.refresh(&Secret::new("r")).await.unwrap_err();
        assert!(matches!(e, Error::Protocol(_)));
        assert!(!format!("{e:?} {e}").contains("token-real"));
    }
}
