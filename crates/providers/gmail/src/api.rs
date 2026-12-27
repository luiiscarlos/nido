//! Cliente de Gmail API: implementa [`MailBackend`] con la sincronización por historial de Gmail.

use std::collections::BTreeSet;
use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use nido_domain::error::{Error, Result};
use nido_domain::model::{
    AccountId, Address, Attachment, AttachmentInfo, Change as MailChange, ContactPhoto, Flags,
    MESSAGE, Mailbox, MailboxRole, Message, MessageBody, MessageHeader, MessageKey,
    OutgoingAttachment, OutgoingMessage, Secret, StoredMessage, SyncCursor, SyncPage,
};
use nido_domain::ports::{
    Authenticator, ContactPhotos, MailBackend, MailDrafts, MailLabels, MailSender,
};
use nido_mail::build::{build_draft, build_message};
use nido_mail::mime::{Headers, Parsed, parse_message};
use reqwest::{Method, Url, redirect};
use serde::Deserialize;
use serde::de::DeserializeOwned;

use crate::photos;
use crate::query::to_gmail;
use crate::sender::verified;

const BASE_URL: &str = "https://gmail.googleapis.com/gmail/v1/users/me";
/// Cada cabecera es una petición de 20 unidades de cuota, de 6.000 por minuto.
const PAGE_SIZE: &str = "50";
const HEADERS: [&str; 8] = [
    "Authentication-Results",
    "From",
    "Reply-To",
    "To",
    "Cc",
    "Subject",
    "Message-ID",
    "References",
];
/// Etiquetas que nido trata como marcas del mensaje ([`Flags`]), no como buzones.
const FLAG_LABELS: [&str; 2] = ["UNREAD", "STARRED"];
/// Esperas de 1, 2, 4… segundos: suman 63, lo que tarda en renovarse la cuota por minuto.
/// Tope del mensaje en base64; Gmail admite unos 35 MB.
const MAX_RAW: usize = 64 << 20;
/// Largest response read: a whole message plus room for its JSON.
const MAX_RESPONSE: usize = MAX_RAW + (1 << 20);
/// Tope de Gmail para un mensaje enviado.
const MAX_SEND: usize = 25 << 20;
const MAX_PHOTO: usize = 256 << 10;
const MAX_RETRIES: u32 = 6;
/// Largo máximo de una búsqueda y de resultados por búsqueda (cada uno cuesta una petición).
const MAX_QUERY: usize = 500;
const MAX_SEARCH: usize = 50;
/// Caracteres que se guardan del extracto de un mensaje.
const MAX_SNIPPET: usize = 200;

pub(crate) enum ApiError {
    Status(u16),
    /// The person did not give the permission it needs.
    Scope,
    /// Done, but the answer makes no sense.
    Unreadable,
    Other(Error),
}

impl From<Error> for ApiError {
    fn from(e: Error) -> Self {
        Self::Other(e)
    }
}

impl From<ApiError> for Error {
    fn from(e: ApiError) -> Self {
        match e {
            ApiError::Other(e) => e,
            ApiError::Unreadable => Error::Protocol("unreadable Gmail response".into()),
            ApiError::Status(401) => Error::InvalidCredentials,
            ApiError::Scope | ApiError::Status(403) => Error::Protocol(
                "Gmail denied access (403); check that the Gmail API is enabled".into(),
            ),
            ApiError::Status(404) => Error::NotFound,
            ApiError::Status(s) => Error::Protocol(format!("Gmail answered HTTP {s}")),
        }
    }
}

/// Peticiones a Gmail API, con reintentos ante límites de cuota y fallos del servidor.
pub(crate) struct Api {
    http: reqwest::Client,
    base: Url,
    retry_delay: Duration,
}

impl Api {
    pub(crate) fn new() -> Result<Self> {
        Self::at(BASE_URL)
    }

    pub(crate) fn at(base: &str) -> Result<Self> {
        let http = reqwest::Client::builder()
            .https_only(true)
            .redirect(redirect::Policy::none())
            .timeout(Duration::from_secs(30))
            .build()
            .map_err(|_| Error::Network("cannot set up the HTTPS client".into()))?;
        Ok(Self {
            http,
            base: Url::parse(base).expect("URL constante"),
            retry_delay: Duration::from_secs(1),
        })
    }

    pub(crate) async fn get<T: DeserializeOwned>(
        &self,
        token: &Secret,
        path: &[&str],
        query: &[(&str, &str)],
    ) -> std::result::Result<T, ApiError> {
        self.request(Method::GET, token, path, query, None).await
    }

    /// A photo of a contact, without the token: whoever serves it does not need it.
    pub(crate) async fn photo(&self, url: Url) -> Result<Vec<u8>> {
        let network = |_| Error::Network("cannot reach Google".into());
        let mut response = self.http.get(url).send().await.map_err(network)?;
        if response.status().as_u16() != 200 {
            return Err(Error::NotFound);
        }
        let mut body = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(network)? {
            if body.len() + chunk.len() > MAX_PHOTO {
                return Err(Error::Protocol("the photo is too large".into()));
            }
            body.extend_from_slice(&chunk);
        }
        Ok(body)
    }

    /// POST con cuerpo JSON. No reintenta los fallos del servidor: el envío pudo haberse hecho.
    pub(crate) async fn post<T: DeserializeOwned>(
        &self,
        token: &Secret,
        path: &[&str],
        body: &serde_json::Value,
    ) -> std::result::Result<T, ApiError> {
        self.request(Method::POST, token, path, &[], Some(body))
            .await
    }

    /// Only a POST is not repeated after a server failure: the other methods leave the same result
    /// however many times they run.
    async fn request<T: DeserializeOwned>(
        &self,
        method: Method,
        token: &Secret,
        path: &[&str],
        query: &[(&str, &str)],
        json: Option<&serde_json::Value>,
    ) -> std::result::Result<T, ApiError> {
        let network = |_| Error::Network("cannot reach Gmail".into());
        let mut url = self.base.clone();
        url.path_segments_mut()
            .expect("URL con ruta")
            .pop_if_empty()
            .extend(path);
        if !query.is_empty() {
            url.query_pairs_mut().extend_pairs(query);
        }
        let mut attempt = 0;
        loop {
            let request = self.http.request(method.clone(), url.clone());
            let request = match json {
                Some(body) => request
                    .header("content-type", "application/json")
                    .body(body.to_string()),
                None => request,
            };
            let mut response = request
                .bearer_auth(token.expose())
                .send()
                .await
                .map_err(network)?;
            let status = response.status().as_u16();
            let mut body = Vec::new();
            while let Some(chunk) = response.chunk().await.map_err(network)? {
                if body.len() + chunk.len() > MAX_RESPONSE {
                    let large = Error::Protocol("Gmail response too large".into());
                    return Err(large.into());
                }
                body.extend_from_slice(&chunk);
            }
            // A deletion answers 204, with nothing to read.
            if status == 204 {
                body = b"null".to_vec();
            }
            if matches!(status, 200 | 204) {
                // Sin el error original: podría citar el contenido del correo.
                return serde_json::from_slice(&body).map_err(|_| ApiError::Unreadable);
            }
            if status == 403 && lacks_scope(&body) {
                return Err(ApiError::Scope);
            }
            let ambiguous = method == Method::POST && matches!(status, 500 | 502..=504);
            if attempt == MAX_RETRIES || ambiguous || !is_temporary(status, &body) {
                return Err(ApiError::Status(status));
            }
            tokio::time::sleep(self.retry_delay * 2u32.pow(attempt)).await;
            attempt += 1;
        }
    }
}

/// For what is sent or saved: a failure of Gmail itself is worth another try later, as if there
/// were no connection.
fn outage(e: ApiError) -> Error {
    match e {
        ApiError::Status(s @ (429 | 500..)) => Error::Network(format!("Gmail answered HTTP {s}")),
        e => e.into(),
    }
}

/// A 403 is also what an API that is not enabled answers; only this reason is the person's.
fn lacks_scope(body: &[u8]) -> bool {
    String::from_utf8_lossy(body).contains("ACCESS_TOKEN_SCOPE_INSUFFICIENT")
}

/// Gmail usa el mismo 403 para la cuota agotada y para la falta de permisos.
fn is_temporary(status: u16, body: &[u8]) -> bool {
    #[derive(Deserialize)]
    struct Body {
        error: Details,
    }
    #[derive(Deserialize)]
    struct Details {
        #[serde(default)]
        errors: Vec<Reason>,
    }
    #[derive(Deserialize)]
    struct Reason {
        #[serde(default)]
        reason: String,
    }
    match status {
        429 | 500 | 502..=504 => true,
        403 => serde_json::from_slice::<Body>(body).is_ok_and(|b| {
            b.error
                .errors
                .iter()
                .any(|e| matches!(&*e.reason, "rateLimitExceeded" | "userRateLimitExceeded"))
        }),
        _ => false,
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Profile {
    pub(crate) email_address: String,
    history_id: String,
}

#[derive(Deserialize)]
struct Labels {
    #[serde(default)]
    labels: Vec<Label>,
}

#[derive(Deserialize)]
struct Label {
    id: String,
    name: String,
    color: Option<LabelColor>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LabelColor {
    background_color: Option<String>,
}

/// `#rrggbb` or nothing: it ends up in a style of the window.
fn hex_color(color: String) -> Option<String> {
    let digits = color.strip_prefix('#')?;
    (digits.len() == 6 && digits.bytes().all(|b| b.is_ascii_hexdigit())).then_some(color)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct MessageList {
    #[serde(default)]
    messages: Vec<MessageRef>,
    next_page_token: Option<String>,
}

#[derive(Deserialize)]
struct MessageRef {
    id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct HistoryList {
    #[serde(default)]
    history: Vec<History>,
    next_page_token: Option<String>,
    history_id: String,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct History {
    messages_added: Vec<Change>,
    messages_deleted: Vec<Change>,
    labels_added: Vec<Change>,
    labels_removed: Vec<Change>,
}

#[derive(Deserialize)]
struct Change {
    message: MessageRef,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct MessageMeta {
    id: String,
    #[serde(default)]
    label_ids: Vec<String>,
    internal_date: Option<String>,
    thread_id: Option<String>,
    snippet: Option<String>,
    size_estimate: Option<u64>,
    payload: Option<Payload>,
    /// Solo con `format=raw`: el mensaje completo en base64url.
    raw: Option<String>,
}

/// A node of the MIME tree. With `format=full`, attachments come as an id instead of their bytes.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Payload {
    #[serde(default)]
    headers: Vec<Header>,
    #[serde(default)]
    mime_type: String,
    #[serde(default)]
    filename: String,
    #[serde(default)]
    body: PartBody,
    #[serde(default)]
    parts: Vec<Payload>,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct PartBody {
    size: usize,
    data: Option<String>,
    attachment_id: Option<String>,
}

impl Payload {
    fn header(&self, name: &str) -> &str {
        self.headers
            .iter()
            .find(|h| h.name.eq_ignore_ascii_case(name))
            .map_or("", |h| &h.value)
    }
}

/// Splits the tree into the first plain part, the first HTML part and everything else.
fn split_parts<'a>(
    part: &'a Payload,
    text: &mut Option<&'a Payload>,
    html: &mut Option<&'a Payload>,
    attachments: &mut Vec<&'a Payload>,
) {
    let kind = part.mime_type.to_ascii_lowercase();
    if kind.starts_with("multipart/") {
        for child in &part.parts {
            split_parts(child, text, html, attachments);
        }
        return;
    }
    let attached = !part.filename.is_empty()
        || part
            .header("Content-Disposition")
            .trim_start()
            .to_ascii_lowercase()
            .starts_with("attachment");
    let slot = match kind.as_str() {
        "text/plain" | "" if !attached => Some(text),
        "text/html" if !attached => Some(html),
        _ => None,
    };
    match slot {
        Some(slot) if slot.is_none() => *slot = Some(part),
        _ => attachments.push(part),
    }
}

fn info_of(part: &Payload) -> AttachmentInfo {
    AttachmentInfo {
        filename: nido_mail::mime::safe_filename(&part.filename),
        content_type: if part.mime_type.is_empty() {
            "application/octet-stream".into()
        } else {
            part.mime_type.to_ascii_lowercase()
        },
        size: part.body.size,
    }
}

#[derive(Deserialize)]
struct Header {
    name: String,
    value: String,
}

/// Punto de sincronización. Como texto: `full:<historyId>:<página>` o
/// `changes:<historyId>:<página>`.
enum Cursor {
    /// Primera descarga. `since` es el historial anterior a empezar, para recoger después
    /// lo que haya cambiado mientras duraba.
    Full {
        since: u64,
        page: String,
    },
    Changes {
        since: u64,
        page: String,
    },
}

impl Cursor {
    fn parse(cursor: &SyncCursor) -> Result<Self> {
        let mut parts = cursor.0.splitn(3, ':');
        let (kind, since, page) = (parts.next(), parts.next(), parts.next());
        let since = since
            .and_then(|s| s.parse().ok())
            .ok_or(Error::CursorExpired)?;
        let page = page.unwrap_or_default().to_owned();
        match kind {
            Some("full") => Ok(Self::Full { since, page }),
            Some("changes") => Ok(Self::Changes { since, page }),
            _ => Err(Error::CursorExpired),
        }
    }

    fn to_domain(&self) -> SyncCursor {
        SyncCursor(match self {
            Self::Full { since, page } => format!("full:{since}:{page}"),
            Self::Changes { since, page } => format!("changes:{since}:{page}"),
        })
    }
}

fn history_id(value: &str) -> Result<u64> {
    value
        .parse()
        .map_err(|_| Error::Protocol("invalid Gmail historyId".into()))
}

/// Parámetros de una petición paginada; `page` vacío pide la primera página.
fn paged<'a>(page: &'a str, extra: (&'a str, &'a str)) -> Vec<(&'a str, &'a str)> {
    let mut query = vec![("maxResults", PAGE_SIZE), extra];
    if !page.is_empty() {
        query.push(("pageToken", page));
    }
    query
}

/// Buzón de **una** cuenta de Gmail.
pub struct GmailBackend<A> {
    api: Api,
    auth: A,
    account: AccountId,
}

impl<A: Authenticator + Send + Sync> GmailBackend<A> {
    pub fn new(auth: A, account: AccountId) -> Result<Self> {
        Ok(Self {
            api: Api::new()?,
            auth,
            account,
        })
    }

    async fn get<T: DeserializeOwned>(
        &self,
        path: &[&str],
        query: &[(&str, &str)],
    ) -> std::result::Result<T, ApiError> {
        let token = self.auth.access_token(&self.account).await?;
        self.api.get(&token, path, query).await
    }

    async fn sync_full(&self, since: u64, page: &str) -> Result<SyncPage> {
        let query = paged(page, ("includeSpamTrash", "true"));
        let list: MessageList = match self.get(&["messages"], &query).await {
            // Gmail ya no reconoce la página guardada.
            Err(ApiError::Status(400)) if !page.is_empty() => return Err(Error::CursorExpired),
            other => other?,
        };
        let next = match list.next_page_token {
            Some(page) => Cursor::Full { since, page },
            None => Cursor::Changes {
                since,
                page: String::new(),
            },
        };
        let ids = list.messages.into_iter().map(|m| m.id).collect();
        // Siempre queda algo: más páginas o los cambios ocurridos durante la descarga.
        self.page(ids, BTreeSet::new(), next, true).await
    }

    async fn sync_changes(&self, since: u64, page: &str) -> Result<SyncPage> {
        let start = since.to_string();
        let query = paged(page, ("startHistoryId", &start));
        let list: HistoryList = match self.get(&["history"], &query).await {
            Err(ApiError::Status(404)) => return Err(Error::CursorExpired),
            Err(ApiError::Status(400)) if !page.is_empty() => return Err(Error::CursorExpired),
            other => other?,
        };
        let has_more = list.next_page_token.is_some();
        let next = match list.next_page_token {
            Some(page) => Cursor::Changes { since, page },
            None => Cursor::Changes {
                since: history_id(&list.history_id)?,
                page: String::new(),
            },
        };
        let (mut changed, mut removed) = (BTreeSet::new(), BTreeSet::new());
        for h in list.history {
            removed.extend(h.messages_deleted.into_iter().map(|c| c.message.id));
            for c in [h.messages_added, h.labels_added, h.labels_removed] {
                changed.extend(c.into_iter().map(|c| c.message.id));
            }
        }
        self.page(changed, removed, next, has_more).await
    }

    /// Descarga las cabeceras de `changed` y monta la página de resultados.
    async fn page(
        &self,
        changed: BTreeSet<String>,
        mut removed: BTreeSet<String>,
        next: Cursor,
        has_more: bool,
    ) -> Result<SyncPage> {
        let ids: Vec<_> = changed
            .into_iter()
            .filter(|id| !removed.contains(id))
            .collect();
        let (headers, vanished) = self.headers_of(&ids, false).await?;
        removed.extend(vanished);
        Ok(SyncPage {
            changed: headers,
            removed: removed.into_iter().map(|id| self.key(id)).collect(),
            cursor: next.to_domain(),
            has_more,
        })
    }

    /// Descarga las cabeceras de `ids`, en el mismo orden. Devuelve aparte los que ya no existen.
    /// Con `partial`, un fallo a mitad (cuota, red) no tira lo ya descargado: se devuelve eso si hay algo.
    async fn headers_of(
        &self,
        ids: &[String],
        partial: bool,
    ) -> Result<(Vec<MessageHeader>, Vec<String>)> {
        let mut query = vec![("format", "metadata")];
        query.extend(HEADERS.map(|h| ("metadataHeaders", h)));
        let (mut headers, mut vanished) = (Vec::new(), Vec::new());
        for id in ids {
            match self.get::<MessageMeta>(&["messages", id], &query).await {
                Ok(meta) => headers.push(self.header(meta)),
                // Se borró entre la lista y esta petición.
                Err(ApiError::Status(404)) => vanished.push(id.clone()),
                Err(_) if partial && !headers.is_empty() => break,
                Err(e) => return Err(e.into()),
            }
        }
        Ok((headers, vanished))
    }

    /// Los ids de Gmail son hexadecimales; así no se cuela nada en la ruta.
    fn check(&self, key: &MessageKey) -> Result<()> {
        if key.account != self.account || !key.id.chars().all(|c| c.is_ascii_alphanumeric()) {
            return Err(Error::NotFound);
        }
        Ok(())
    }

    async fn act(&self, path: &[&str], body: &serde_json::Value) -> Result<()> {
        let token = self.auth.access_token(&self.account).await?;
        match self.api.post(&token, path, body).await {
            // Gmail has done it and nothing of the answer is needed.
            Ok(serde::de::IgnoredAny) | Err(ApiError::Unreadable) => Ok(()),
            Err(e) => Err(outage(e)),
        }
    }

    /// The whole message, attachments included.
    async fn raw(&self, key: &MessageKey) -> Result<(MessageMeta, Vec<u8>, Parsed)> {
        self.check(key)?;
        let meta: MessageMeta = self
            .get(&["messages", &key.id], &[("format", "raw")])
            .await?;
        let unreadable = || Error::Protocol("unreadable Gmail message".into());
        let encoded = meta.raw.as_deref().ok_or_else(unreadable)?;
        if encoded.len() > MAX_RAW {
            return Err(Error::Protocol("Gmail message too large".into()));
        }
        let raw = URL_SAFE_NO_PAD
            .decode(encoded.trim_end_matches('='))
            .map_err(|_| unreadable())?;
        let parsed = parse_message(&raw).ok_or_else(unreadable)?;
        Ok((meta, raw, parsed))
    }

    async fn part_text(&self, key: &MessageKey, part: &Payload) -> Result<String> {
        let bytes = self.part_bytes(key, part).await?;
        Ok(nido_mail::mime::decode_text(
            part.header("Content-Type"),
            bytes,
        ))
    }

    /// Contents of a part. Gmail leaves large ones out of the message and gives an id instead.
    async fn part_bytes(&self, key: &MessageKey, part: &Payload) -> Result<Vec<u8>> {
        #[derive(Deserialize)]
        struct Data {
            data: String,
        }
        let encoded = match (&part.body.data, &part.body.attachment_id) {
            (Some(data), _) => data.clone(),
            (None, Some(id)) => {
                let path = ["messages", &key.id, "attachments", id];
                self.get::<Data>(&path, &[]).await?.data
            }
            (None, None) => return Ok(Vec::new()),
        };
        let unreadable = || Error::Protocol("unreadable Gmail message".into());
        if encoded.len() > MAX_RAW {
            return Err(Error::Protocol("Gmail message too large".into()));
        }
        URL_SAFE_NO_PAD
            .decode(encoded.trim_end_matches('='))
            .map_err(|_| unreadable())
    }

    async fn payload_of(&self, key: &MessageKey) -> Result<(MessageMeta, Payload)> {
        self.check(key)?;
        let mut meta: MessageMeta = self
            .get(&["messages", &key.id], &[("format", "full")])
            .await?;
        let payload = meta
            .payload
            .take()
            .ok_or_else(|| Error::Protocol("unreadable Gmail message".into()))?;
        Ok((meta, payload))
    }

    fn key(&self, id: String) -> MessageKey {
        MessageKey {
            account: self.account.clone(),
            id,
        }
    }

    fn header(&self, meta: MessageMeta) -> MessageHeader {
        let fields = meta.payload.map(|p| p.headers).unwrap_or_default();
        let h = nido_mail::mime::parse_headers(fields.iter().map(|h| (&*h.name, &*h.value)));
        let results = fields
            .iter()
            .find(|h| h.name.eq_ignore_ascii_case("Authentication-Results"))
            .map_or("", |h| &h.value);
        let from = h.from.as_ref().map_or("", |a| &a.email);
        let verified = verified(results, from);
        let header = self.header_with(
            meta.id,
            meta.label_ids,
            meta.internal_date,
            (meta.thread_id, meta.snippet, meta.size_estimate),
            h,
        );
        MessageHeader { verified, ..header }
    }

    fn header_with(
        &self,
        id: String,
        label_ids: Vec<String>,
        internal_date: Option<String>,
        (thread_id, snippet, size): (Option<String>, Option<String>, Option<u64>),
        h: Headers,
    ) -> MessageHeader {
        let has = |label: &str| label_ids.iter().any(|l| l == label);
        let flags = Flags {
            seen: !has("UNREAD"),
            flagged: has("STARRED"),
            draft: has("DRAFT"),
            // Gmail no indica si un mensaje se ha respondido.
            answered: false,
        };
        MessageHeader {
            verified: false,
            key: self.key(id),
            // Fecha de recepción de Gmail, en milisegundos; la cabecera Date la pone el remitente.
            date: internal_date
                .and_then(|ms| ms.parse::<i64>().ok())
                .map(|ms| ms.div_euclid(1000)),
            flags,
            mailboxes: label_ids
                .into_iter()
                .filter(|l| !FLAG_LABELS.contains(&l.as_str()))
                .collect(),
            message_id: h.message_id,
            references: h.references,
            subject: h.subject,
            from: h.from,
            reply_to: Some(h.reply_to),
            to: h.to,
            cc: h.cc,
            // Los ids de Gmail son hexadecimales; cualquier otra cosa no es de fiar.
            thread_id: thread_id.filter(|t| {
                !t.is_empty() && t.len() <= 64 && t.chars().all(|c| c.is_ascii_alphanumeric())
            }),
            snippet: snippet.map(|s| plain_snippet(&s)),
            size,
        }
    }
}

/// Texto plano del `snippet` de Gmail, que llega con entidades HTML (`&#39;`, `&amp;`...).
/// Se quitan los caracteres de control y se acota: el remitente lo escribe.
fn plain_snippet(raw: &str) -> String {
    let mut out = String::new();
    let mut rest = raw;
    while let Some(i) = rest.find('&') {
        out.push_str(&rest[..i]);
        rest = &rest[i..];
        let decoded = rest.find(';').filter(|&end| end <= 10).and_then(|end| {
            let c = match &rest[1..end] {
                "amp" => '&',
                "lt" => '<',
                "gt" => '>',
                "quot" => '"',
                "apos" => '\'',
                n => {
                    let n = n.strip_prefix('#')?;
                    let code = match n.strip_prefix(['x', 'X']) {
                        Some(hex) => u32::from_str_radix(hex, 16).ok()?,
                        None => n.parse().ok()?,
                    };
                    char::from_u32(code)?
                }
            };
            Some((c, end + 1))
        });
        match decoded {
            Some((c, len)) => {
                out.push(c);
                rest = &rest[len..];
            }
            None => {
                out.push('&');
                rest = &rest[1..];
            }
        }
    }
    out.push_str(rest);
    // Sin controles ni marcas de dirección o ancho cero: no se puede esconder ni invertir texto.
    out.chars()
        .filter(|c| {
            !c.is_control()
                && !matches!(c, '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}' | '\u{feff}')
        })
        .take(MAX_SNIPPET)
        .collect()
}

impl<A: Authenticator + Send + Sync> MailBackend for GmailBackend<A> {
    async fn list_mailboxes(&self) -> Result<Vec<Mailbox>> {
        let list: Labels = self.get(&["labels"], &[]).await?;
        Ok(list
            .labels
            .into_iter()
            .filter(|l| !FLAG_LABELS.contains(&l.id.as_str()))
            .map(|l| Mailbox {
                role: match l.id.as_str() {
                    "INBOX" => Some(MailboxRole::Inbox),
                    "SENT" => Some(MailboxRole::Sent),
                    "DRAFT" => Some(MailboxRole::Drafts),
                    "TRASH" => Some(MailboxRole::Trash),
                    "SPAM" => Some(MailboxRole::Junk),
                    _ => None,
                },
                id: l.id,
                name: l.name,
                color: l.color.and_then(|c| c.background_color).and_then(hex_color),
            })
            .collect())
    }

    async fn sync(&self, cursor: Option<&SyncCursor>) -> Result<SyncPage> {
        match cursor.map(Cursor::parse).transpose()? {
            None => {
                let profile: Profile = self.get(&["profile"], &[]).await?;
                self.sync_full(history_id(&profile.history_id)?, "").await
            }
            Some(Cursor::Full { since, page }) => self.sync_full(since, &page).await,
            Some(Cursor::Changes { since, page }) => self.sync_changes(since, &page).await,
        }
    }

    async fn fetch_message(&self, key: &MessageKey) -> Result<Message> {
        let (meta, _, parsed) = self.raw(key).await?;
        Ok(Message {
            header: self.header_with(
                meta.id,
                meta.label_ids,
                meta.internal_date,
                (meta.thread_id, meta.snippet, meta.size_estimate),
                parsed.headers,
            ),
            body: parsed.body,
            attachments: parsed.attachments,
        })
    }

    async fn fetch_original(&self, key: &MessageKey) -> Result<Attachment> {
        let (_, raw, parsed) = self.raw(key).await?;
        let subject = parsed.headers.subject.as_deref().unwrap_or_default();
        let name = nido_mail::mime::safe_filename(subject).unwrap_or_else(|| "message".into());
        Ok(Attachment {
            filename: Some(format!("{name}.eml")),
            content_type: MESSAGE.into(),
            data: nido_mail::mime::without_bcc(&raw),
        })
    }

    async fn fetch_attachment(&self, key: &MessageKey, index: usize) -> Result<Attachment> {
        let (_, payload) = self.payload_of(key).await?;
        let (mut text, mut html, mut parts) = (None, None, Vec::new());
        split_parts(&payload, &mut text, &mut html, &mut parts);
        let part = parts.get(index).ok_or(Error::NotFound)?;
        let info = info_of(part);
        Ok(Attachment {
            filename: info.filename,
            content_type: info.content_type,
            data: self.part_bytes(key, part).await?,
        })
    }

    async fn fetch_body(&self, key: &MessageKey) -> Result<StoredMessage> {
        let (meta, payload) = self.payload_of(key).await?;
        let (mut text, mut html, mut attachments) = (None, None, Vec::new());
        split_parts(&payload, &mut text, &mut html, &mut attachments);
        let mut body = MessageBody {
            text: None,
            html: None,
        };
        if let Some(part) = text {
            body.text = Some(self.part_text(key, part).await?);
        }
        if let Some(part) = html {
            body.html = Some(self.part_text(key, part).await?);
        }
        let h = nido_mail::mime::parse_headers(
            payload
                .headers
                .iter()
                .filter(|h| HEADERS.iter().any(|w| w.eq_ignore_ascii_case(&h.name)))
                .map(|h| (&*h.name, &*h.value)),
        );
        Ok(StoredMessage {
            header: self.header_with(
                meta.id,
                meta.label_ids,
                meta.internal_date,
                (meta.thread_id, meta.snippet, meta.size_estimate),
                h,
            ),
            body,
            attachments: attachments.into_iter().map(info_of).collect(),
        })
    }

    async fn modify(&self, key: &MessageKey, change: &MailChange) -> Result<()> {
        self.check(key)?;
        // En Gmail, leído y destacado también son etiquetas: UNREAD (al revés) y STARRED.
        // Si `seen`/`flagged` están puestos mandan sobre las mismas etiquetas de `add`/`remove`.
        let own = |l: &&String| {
            !((l.as_str() == "UNREAD" && change.seen.is_some())
                || (l.as_str() == "STARRED" && change.flagged.is_some()))
        };
        let mut add: Vec<String> = change.add.iter().filter(own).cloned().collect();
        let mut remove: Vec<String> = change.remove.iter().filter(own).cloned().collect();
        for (label, on) in [
            ("UNREAD", change.seen.map(|s| !s)),
            ("STARRED", change.flagged),
        ] {
            match on {
                Some(true) => add.push(label.into()),
                Some(false) => remove.push(label.into()),
                None => {}
            }
        }
        let body = serde_json::json!({ "addLabelIds": add, "removeLabelIds": remove });
        self.act(&["messages", &key.id, "modify"], &body).await
    }

    async fn trash(&self, key: &MessageKey) -> Result<()> {
        self.check(key)?;
        self.act(&["messages", &key.id, "trash"], &serde_json::json!({}))
            .await
    }

    async fn search(&self, query: &str, limit: usize) -> Result<Vec<MessageHeader>> {
        if query.chars().count() > MAX_QUERY {
            return Err(Error::Protocol("the search is too long".into()));
        }
        // An empty one would list the whole mailbox.
        let Some(query) = to_gmail(query) else {
            return Ok(vec![]);
        };
        // Una petición por mensaje: se acota para no agotar la cuota.
        let max = limit.clamp(1, MAX_SEARCH).to_string();
        // Sin operadores como `in:trash`, Gmail deja fuera la papelera y el spam; ordena de más reciente a más antiguo.
        let list: MessageList = self
            .get(&["messages"], &[("q", &query), ("maxResults", &max)])
            .await?;
        let ids: Vec<_> = list.messages.into_iter().map(|m| m.id).collect();
        Ok(self.headers_of(&ids, true).await?.0)
    }
}

impl<A: Authenticator + Send + Sync> ContactPhotos for GmailBackend<A> {
    async fn contact_photos(&self) -> Result<Vec<ContactPhoto>> {
        let token = self.auth.access_token(&self.account).await?;
        photos::list(&photos::api()?, &token).await
    }

    async fn contact_photo(&self, url: &str) -> Result<Vec<u8>> {
        let url = photos::google_photo(url).ok_or(Error::NotFound)?;
        self.api.photo(url).await
    }
}

impl<A: Authenticator + Send + Sync> MailSender for GmailBackend<A> {
    async fn send(&self, message: &OutgoingMessage) -> Result<()> {
        self.act(
            &["messages", "send"],
            &encoded(message, build_message(message)?)?,
        )
        .await
    }
}

/// Longest name Gmail takes for a label.
const MAX_LABEL: usize = 225;

/// `name` as it is sent, if Gmail takes it.
fn label_name(name: &str) -> Result<&str> {
    let name = name.trim();
    let valid = (1..=MAX_LABEL).contains(&name.chars().count()) && !name.contains(char::is_control);
    valid
        .then_some(name)
        .ok_or_else(|| Error::Protocol("bad label name".into()))
}

impl<A: Authenticator + Send + Sync> GmailBackend<A> {
    async fn change_label(
        &self,
        method: Method,
        id: &str,
        body: Option<&serde_json::Value>,
    ) -> Result<()> {
        // Not `NotFound`, which would say that the label is already gone.
        let id = plain_id(id).map_err(|_| Error::Protocol("bad label id".into()))?;
        let path = ["labels", id];
        let token = self.auth.access_token(&self.account).await?;
        self.api
            .request(method, &token, &path, &[], body)
            .await
            .map(|_: serde::de::IgnoredAny| ())
            .map_err(outage)
    }
}

impl<A: Authenticator + Send + Sync> MailLabels for GmailBackend<A> {
    async fn create_label(&self, name: &str) -> Result<Mailbox> {
        let body = serde_json::json!({ "name": label_name(name)? });
        let token = self.auth.access_token(&self.account).await?;
        let label: Label = self.api.post(&token, &["labels"], &body).await?;
        Ok(Mailbox {
            id: label.id,
            name: label.name,
            role: None,
            color: None,
        })
    }

    async fn rename_label(&self, id: &str, name: &str) -> Result<()> {
        let body = serde_json::json!({ "name": label_name(name)? });
        self.change_label(Method::PATCH, id, Some(&body)).await
    }

    async fn delete_label(&self, id: &str) -> Result<()> {
        self.change_label(Method::DELETE, id, None).await
    }

    async fn set_label_color(&self, id: &str, color: &str) -> Result<()> {
        if !crate::LABEL_COLORS.contains(&color) {
            return Err(Error::Protocol("bad label colour".into()));
        }
        // Gmail asks for both. The text is what its own page writes on that background.
        let body =
            serde_json::json!({ "color": { "backgroundColor": color, "textColor": "#ffffff" } });
        self.change_label(Method::PATCH, id, Some(&body)).await
    }
}

/// A message as Gmail takes it.
fn encoded(message: &OutgoingMessage, raw: Vec<u8>) -> Result<serde_json::Value> {
    if raw.len() > MAX_SEND {
        return Err(Error::Protocol("message too large".into()));
    }
    let mut body = serde_json::json!({ "raw": URL_SAFE_NO_PAD.encode(raw) });
    if let Some(thread) = &message.thread_id {
        body["threadId"] = thread.as_str().into();
    }
    Ok(body)
}

/// Draft ids look like `r-123456`, and label ids like `Label_12`. They come back from the window.
fn plain_id(id: &str) -> Result<&str> {
    let valid = (1..=64).contains(&id.len())
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'));
    valid.then_some(id).ok_or(Error::NotFound)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DraftList {
    #[serde(default)]
    drafts: Vec<DraftRef>,
    next_page_token: Option<String>,
}

#[derive(Deserialize)]
struct DraftRef {
    id: String,
    message: Option<DraftMessage>,
}

#[derive(Deserialize)]
struct DraftMessage {
    id: String,
}

/// Pages of 500 drafts looked through to find one.
const MAX_DRAFT_PAGES: usize = 10;

impl<A: Authenticator + Send + Sync> GmailBackend<A> {
    async fn draft_of(&self, key: &MessageKey) -> Result<String> {
        let mut page = String::new();
        for _ in 0..MAX_DRAFT_PAGES {
            let mut query = vec![("maxResults", "500")];
            if !page.is_empty() {
                query.push(("pageToken", &page));
            }
            let list: DraftList = self.get(&["drafts"], &query).await?;
            let found = list
                .drafts
                .into_iter()
                .find(|d| d.message.as_ref().is_some_and(|m| m.id == key.id));
            if let Some(draft) = found {
                return Ok(draft.id);
            }
            match list.next_page_token {
                Some(next) => page = next,
                None => break,
            }
        }
        Err(Error::NotFound)
    }
}

impl<A: Authenticator + Send + Sync> MailDrafts for GmailBackend<A> {
    async fn save_draft(&self, id: Option<&str>, message: &OutgoingMessage) -> Result<String> {
        let body = serde_json::json!({ "message": encoded(message, build_draft(message)?)? });
        let (method, path) = match id {
            Some(id) => (Method::PUT, vec!["drafts", plain_id(id)?]),
            None => (Method::POST, vec!["drafts"]),
        };
        let token = self.auth.access_token(&self.account).await?;
        let saved: DraftRef = self
            .api
            .request(method, &token, &path, &[], Some(&body))
            .await
            .map_err(outage)?;
        Ok(saved.id)
    }

    async fn send_draft(&self, id: &str, message: &OutgoingMessage) -> Result<()> {
        let body = serde_json::json!({
            "id": plain_id(id)?,
            "message": encoded(message, build_message(message)?)?,
        });
        self.act(&["drafts", "send"], &body).await
    }

    async fn delete_draft(&self, id: &str) -> Result<()> {
        let path = ["drafts", plain_id(id)?];
        let token = self.auth.access_token(&self.account).await?;
        let _: serde::de::IgnoredAny = self
            .api
            .request(Method::DELETE, &token, &path, &[], None)
            .await?;
        Ok(())
    }

    async fn open_draft(&self, key: &MessageKey) -> Result<(String, OutgoingMessage)> {
        self.check(key)?;
        let id = self.draft_of(key).await?;
        let (meta, _, parsed) = self.raw(key).await?;
        let h = parsed.headers;
        let message = OutgoingMessage {
            from: h.from.unwrap_or(Address {
                name: None,
                email: String::new(),
            }),
            to: h.to,
            cc: h.cc,
            bcc: h.bcc,
            reply_to: h.reply_to,
            subject: h.subject.unwrap_or_default(),
            body: MessageBody {
                text: Some(parsed.body.text.unwrap_or_default()),
                html: parsed.body.html.filter(|_| parsed.formatted),
            },
            // The message answered is the last one of the thread (RFC 5322 §3.6.4).
            in_reply_to: h.references.last().cloned(),
            // A draft that answers nothing is a conversation of its own, which needs no keeping.
            thread_id: meta.thread_id.filter(|_| !h.references.is_empty()),
            references: h.references,
            attachments: parsed
                .attachments
                .into_iter()
                .map(|a| OutgoingAttachment {
                    filename: a.filename.unwrap_or_else(|| "attachment".into()),
                    content_type: a.content_type,
                    data: a.data,
                    content_id: None,
                })
                .collect(),
        };
        Ok((id, message))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    struct FixedToken;

    impl Authenticator for FixedToken {
        async fn access_token(&self, _: &AccountId) -> Result<Secret> {
            Ok(Secret::new("acceso"))
        }
    }

    type Requests = Arc<Mutex<Vec<String>>>;

    /// Gmail de mentira: `reply` recibe la ruta con su consulta y devuelve estado y cuerpo.
    async fn gmail(
        reply: impl Fn(&str) -> (u16, String) + Send + 'static,
    ) -> (GmailBackend<FixedToken>, Requests) {
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let seen = Requests::default();
        let log = seen.clone();
        tokio::spawn(async move {
            loop {
                let (mut stream, _) = listener.accept().await.unwrap();
                let mut data = Vec::new();
                let end = loop {
                    let mut chunk = [0; 4096];
                    let n = stream.read(&mut chunk).await.unwrap();
                    assert_ne!(n, 0);
                    data.extend_from_slice(&chunk[..n]);
                    if let Some(i) = data.windows(4).position(|w| w == b"\r\n\r\n") {
                        break i + 4;
                    }
                };
                let head = String::from_utf8(data[..end].to_vec()).unwrap();
                assert!(head.contains("Bearer acceso"));
                let length: usize = head
                    .to_lowercase()
                    .split("content-length: ")
                    .nth(1)
                    .map_or(0, |l| l.split("\r\n").next().unwrap().parse().unwrap());
                while data.len() < end + length {
                    let mut chunk = [0; 4096];
                    let n = stream.read(&mut chunk).await.unwrap();
                    assert_ne!(n, 0);
                    data.extend_from_slice(&chunk[..n]);
                }
                let sent = String::from_utf8(data[end..].to_vec()).unwrap();
                let target = head.split(' ').nth(1).unwrap().to_owned();
                let (status, body) = reply(&target);
                log.lock().unwrap().push(format!("{target}{sent}"));
                let text = format!(
                    "HTTP/1.1 {status} X\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                stream.write_all(text.as_bytes()).await.unwrap();
            }
        });
        let api = Api {
            http: reqwest::Client::new(),
            base: Url::parse(&format!("http://127.0.0.1:{port}")).unwrap(),
            retry_delay: Duration::ZERO,
        };
        let backend = GmailBackend {
            api,
            auth: FixedToken,
            account: AccountId("gmail:a@example.com".into()),
        };
        (backend, seen)
    }

    #[tokio::test]
    async fn modifica_etiquetas_sin_pisar_las_demas_y_borra_a_la_papelera() {
        let (backend, seen) = gmail(|_| (200, "{}".into())).await;
        let key = MessageKey {
            account: AccountId("gmail:a@example.com".into()),
            id: "abc1".into(),
        };
        let change = MailChange {
            seen: Some(true),
            flagged: Some(false),
            add: vec!["Label_1".into()],
            remove: vec!["INBOX".into()],
        };
        backend.modify(&key, &change).await.unwrap();
        backend.trash(&key).await.unwrap();
        let bad = MessageKey {
            id: "../x".into(),
            ..key
        };
        assert!(matches!(backend.trash(&bad).await, Err(Error::NotFound)));
        let seen = seen.lock().unwrap();
        assert_eq!(seen.len(), 2);
        assert_eq!(
            seen[0],
            r#"/messages/abc1/modify{"addLabelIds":["Label_1"],"removeLabelIds":["INBOX","UNREAD","STARRED"]}"#
        );
        assert_eq!(seen[1], "/messages/abc1/trash{}");
    }

    #[tokio::test]
    async fn envia_el_mensaje_en_base64_y_no_reintenta_un_fallo_del_servidor() {
        use nido_domain::model::{Address, MessageBody};
        let status = Arc::new(Mutex::new(200));
        let s = status.clone();
        let (backend, seen) = gmail(move |_| (*s.lock().unwrap(), "{\"id\":\"1\"}".into())).await;
        let me = Address {
            name: None,
            email: "yo@example.com".into(),
        };
        let m = OutgoingMessage {
            from: me.clone(),
            to: vec![me],
            cc: vec![],
            bcc: vec![],
            reply_to: vec![],
            subject: "Hola".into(),
            body: MessageBody {
                text: Some("texto".into()),
                html: None,
            },
            in_reply_to: None,
            references: vec![],
            thread_id: None,
            attachments: vec![],
        };
        backend.send(&m).await.unwrap();
        *status.lock().unwrap() = 503;
        // To be tried later; a read that fails the same way is only about that message.
        assert!(matches!(backend.send(&m).await, Err(Error::Network(_))));
        // Done, whatever the answer says: taken for a refusal, it would be sent again.
        let (garbled, _) = gmail(|_| (200, "<html>".into())).await;
        garbled.send(&m).await.unwrap();
        let seen = seen.lock().unwrap();
        assert_eq!(seen.len(), 2, "{seen:?}");
        let raw = seen[0]
            .strip_prefix("/messages/send{\"raw\":\"")
            .and_then(|r| r.strip_suffix("\"}"))
            .unwrap();
        let raw = String::from_utf8(URL_SAFE_NO_PAD.decode(raw).unwrap()).unwrap();
        assert!(raw.contains("Subject: Hola"));
    }

    fn message(id: &str, labels: &str) -> (u16, String) {
        let body = format!(
            r#"{{"id":"{id}","labelIds":[{labels}],"internalDate":"1700000000999","sizeEstimate":1234,"threadId":"t1","snippet":"Hola &amp; adi&#243;s",
                "payload":{{"headers":[{{"name":"Subject","value":"Hola"}},
                {{"name":"From","value":"Ana <ana@example.com>"}}]}}}}"#
        );
        (200, body)
    }

    fn ids(page: &SyncPage) -> (Vec<&str>, Vec<&str>) {
        (
            page.changed.iter().map(|h| h.key.id.as_str()).collect(),
            page.removed.iter().map(|k| k.id.as_str()).collect(),
        )
    }

    #[tokio::test]
    async fn primera_descarga_por_paginas_y_luego_cambios() {
        let (backend, seen) = gmail(|t| match t {
            "/profile" => (200, r#"{"emailAddress":"a","historyId":"7"}"#.into()),
            t if t.starts_with("/messages?") && t.contains("pageToken=p2") => {
                (200, r#"{"messages":[{"id":"m2"}]}"#.into())
            }
            t if t.starts_with("/messages?") => (
                200,
                r#"{"messages":[{"id":"m1"},{"id":"ido"}],"nextPageToken":"p2"}"#.into(),
            ),
            t if t.starts_with("/messages/m1?") => message("m1", r#""INBOX","UNREAD""#),
            t if t.starts_with("/messages/m2?") => message("m2", r#""SENT","STARRED""#),
            t if t.starts_with("/history?") => (200, r#"{"historyId":"9"}"#.into()),
            _ => (404, String::new()),
        })
        .await;

        let first = backend.sync(None).await.unwrap();
        assert_eq!(ids(&first), (vec!["m1"], vec!["ido"]));
        assert_eq!(first.cursor.0, "full:7:p2");
        let h = &first.changed[0];
        assert_eq!(h.mailboxes, ["INBOX"]);
        assert!(!h.flags.seen && !h.flags.flagged);
        assert_eq!(h.date, Some(1_700_000_000));
        assert_eq!(h.subject.as_deref(), Some("Hola"));
        assert_eq!(h.from.as_ref().unwrap().email, "ana@example.com");

        let second = backend.sync(Some(&first.cursor)).await.unwrap();
        assert!(second.has_more && second.changed[0].flags.flagged);
        assert_eq!(second.cursor.0, "changes:7:");

        let last = backend.sync(Some(&second.cursor)).await.unwrap();
        assert!(!last.has_more && last.changed.is_empty());
        assert_eq!(last.cursor.0, "changes:9:");
        let seen = seen.lock().unwrap();
        assert!(seen.iter().any(|t| t.contains("includeSpamTrash=true")));
        assert!(seen.last().unwrap().contains("startHistoryId=7"));
    }

    #[tokio::test]
    async fn los_cambios_distinguen_modificados_y_borrados() {
        let (backend, seen) = gmail(|t| match t {
            t if t.starts_with("/history?") => (
                200,
                r#"{"historyId":"20","nextPageToken":"h2","history":[
                    {"id":"11","messagesAdded":[{"message":{"id":"nuevo"}}]},
                    {"id":"12","labelsRemoved":[{"message":{"id":"leido"},"labelIds":["UNREAD"]}]},
                    {"id":"13","messagesAdded":[{"message":{"id":"fugaz"}}]},
                    {"id":"14","messagesDeleted":[{"message":{"id":"fugaz"}}]}]}"#
                    .into(),
            ),
            t if t.starts_with("/messages/nuevo?") => message("nuevo", r#""INBOX""#),
            t if t.starts_with("/messages/leido?") => message("leido", r#""INBOX""#),
            _ => (400, String::new()),
        })
        .await;
        let page = backend
            .sync(Some(&SyncCursor("changes:10:".into())))
            .await
            .unwrap();
        assert_eq!(ids(&page), (vec!["leido", "nuevo"], vec!["fugaz"]));
        // Hasta la última página se conserva el punto de partida.
        assert!(page.has_more);
        assert_eq!(page.cursor.0, "changes:10:h2");
        assert!(!seen.lock().unwrap().iter().any(|t| t.contains("fugaz")));
    }

    #[tokio::test]
    async fn search_sends_the_query_and_returns_headers_in_the_server_order() {
        let (backend, seen) = gmail(|target| {
            if target.starts_with("/messages?") {
                (
                    200,
                    r#"{"messages":[{"id":"b2"},{"id":"gone"},{"id":"a1"}]}"#.into(),
                )
            } else if target.contains("/gone") {
                (404, "{}".into())
            } else {
                message(target.split(['/', '?']).nth(2).unwrap(), r#""INBOX""#)
            }
        })
        .await;
        let found = backend
            .search("  from:ana has:attachment ñ&x ", 500)
            .await
            .unwrap();
        assert_eq!(
            found.iter().map(|h| h.key.id.as_str()).collect::<Vec<_>>(),
            ["b2", "a1"]
        );
        assert_eq!(found[0].size, Some(1234));
        assert_eq!(found[0].thread_id.as_deref(), Some("t1"));
        assert_eq!(found[0].snippet.as_deref(), Some("Hola & adi\u{f3}s"));
        let first = seen.lock().unwrap()[0].clone();
        // Trimmed, percent-encoded, and the limit is capped.
        assert!(
            first.contains("q=from%3Aana+has%3Aattachment+%C3%B1%26x"),
            "{first}"
        );
        assert!(first.contains("maxResults=50"), "{first}");
    }

    #[tokio::test]
    async fn contact_photos_are_read_page_by_page_without_the_drawn_ones() {
        let (backend, seen) = gmail(|target| {
            if target.contains("pageToken=2") {
                let one = r#"{"connections":[{"emailAddresses":[{"value":"b@x.com"}],"photos":[{"url":"https://lh3.googleusercontent.com/b"}]}]}"#;
                return (200, one.into());
            }
            let all = r#"{"nextPageToken":"2","connections":[
                {"emailAddresses":[{"value":"Ana@X.com"},{"value":"b@x.com"}],"photos":[{"url":"https://lh3.googleusercontent.com/a"}]},
                {"emailAddresses":[{"value":"c@x.com"}],"photos":[{"url":"https://lh3.googleusercontent.com/c","default":true}]},
                {"emailAddresses":[{"value":"d@x.com"}],"photos":[{"url":"https://evil.example/d"}]},
                {"emailAddresses":[{"value":"e@x.com"}]},{}]}"#;
            (200, all.into())
        })
        .await;
        let found = photos::list(&backend.api, &Secret::new("acceso"))
            .await
            .unwrap();
        let found: Vec<_> = found.iter().map(|p| (&*p.email, &*p.url)).collect();
        let url = "https://lh3.googleusercontent.com/a";
        assert_eq!(found, [("ana@x.com", url), ("b@x.com", url)]);
        assert_eq!(seen.lock().unwrap().len(), 2);

        let (backend, _) = gmail(|_| (403, "{}".into())).await;
        assert!(matches!(
            photos::list(&backend.api, &Secret::new("acceso")).await,
            Err(Error::Protocol(_))
        ));
        let refused =
            r#"{"error":{"code":403,"details":[{"reason":"ACCESS_TOKEN_SCOPE_INSUFFICIENT"}]}}"#;
        let (backend, _) = gmail(move |_| (403, refused.into())).await;
        assert!(matches!(
            photos::list(&backend.api, &Secret::new("acceso")).await,
            Err(Error::Unsupported(_))
        ));
    }

    #[tokio::test]
    async fn search_ignores_blank_queries_and_rejects_huge_ones() {
        let (backend, seen) = gmail(|_| (200, "{}".into())).await;
        assert!(backend.search("   ", 10).await.unwrap().is_empty());
        assert!(backend.search(&"a".repeat(501), 10).await.is_err());
        assert!(seen.lock().unwrap().is_empty());
    }

    #[test]
    fn the_snippet_is_decoded_to_plain_text_and_bounded() {
        assert_eq!(
            plain_snippet("Hola &amp; adi&oacute;s &#39;x&#39; &lt;b&gt; &#x1F600; &quot;"),
            "Hola & adi&oacute;s 'x' <b> \u{1F600} \""
        );
        assert_eq!(
            plain_snippet("a&b &; &#; &#99999999; &#xZZ; fin"),
            "a&b &; &#; &#99999999; &#xZZ; fin"
        );
        assert_eq!(plain_snippet("a\u{1b}[0m\nb"), "a[0mb");
        assert_eq!(plain_snippet("a\u{202e}b\u{200b}c&#x202e;d"), "abcd");
        assert_eq!(plain_snippet(&"x".repeat(500)).chars().count(), MAX_SNIPPET);
    }

    #[tokio::test]
    async fn lee_el_mensaje_completo() {
        let mime =
            "From: Ana <ana@example.com>\r\nBcc: z@example.com\r\nSubject: Hola\r\n\r\ncuerpo";
        let raw = URL_SAFE_NO_PAD.encode(mime);
        let (backend, seen) = gmail(move |_| {
            let body = format!(
                r#"{{"id":"m1","labelIds":["INBOX","UNREAD"],"internalDate":"1700000000999","raw":"{raw}="}}"#
            );
            (200, body)
        })
        .await;
        let key = MessageKey {
            account: AccountId("gmail:a@example.com".into()),
            id: "m1".into(),
        };
        let m = backend.fetch_message(&key).await.unwrap();
        assert_eq!(m.body.text.as_deref(), Some("cuerpo"));
        assert_eq!(m.header.subject.as_deref(), Some("Hola"));
        assert_eq!(
            (m.header.date, m.header.flags.seen),
            (Some(1_700_000_000), false)
        );
        assert_eq!(m.header.mailboxes, ["INBOX"]);
        assert_eq!(seen.lock().unwrap()[0], "/messages/m1?format=raw");
        let file = backend.fetch_original(&key).await.unwrap();
        assert_eq!(file.filename.as_deref(), Some("Hola.eml"));
        assert_eq!(
            file.data,
            b"From: Ana <ana@example.com>\r\nSubject: Hola\r\n\r\ncuerpo"
        );

        let other = MessageKey {
            account: AccountId("gmail:otra@example.com".into()),
            id: "m1".into(),
        };
        assert!(matches!(
            backend.fetch_message(&other).await,
            Err(Error::NotFound)
        ));
        let bad = MessageKey {
            account: key.account.clone(),
            id: "..".into(),
        };
        assert!(matches!(
            backend.fetch_message(&bad).await,
            Err(Error::NotFound)
        ));
        assert_eq!(seen.lock().unwrap().len(), 2);
    }

    #[tokio::test]
    async fn reading_a_body_leaves_the_attachments_on_the_server() {
        let b64 = |s: &str| URL_SAFE_NO_PAD.encode(s);
        let (plain, big) = (b64("hola"), b64("<b>grande</b>"));
        let (backend, seen) = gmail(move |t| match t {
            "/messages/m1?format=full" => (
                200,
                format!(
                    r#"{{"id":"m1","payload":{{"mimeType":"multipart/mixed",
                    "headers":[{{"name":"Subject","value":"Hola"}}],"parts":[
                      {{"mimeType":"multipart/alternative","parts":[
                        {{"mimeType":"text/plain","body":{{"size":4,"data":"{plain}"}}}},
                        {{"mimeType":"text/html","body":{{"size":13,"attachmentId":"htmlpart"}}}}]}},
                      {{"mimeType":"application/pdf","filename":"factura.pdf",
                        "body":{{"size":999,"attachmentId":"pdfpart"}}}}]}}}}"#
                ),
            ),
            "/messages/m1/attachments/htmlpart" => (200, format!(r#"{{"data":"{big}"}}"#)),
            "/messages/m1/attachments/pdfpart" => (200, r#"{"data":"cGRm"}"#.into()),
            _ => (404, String::new()),
        })
        .await;
        let key = MessageKey {
            account: AccountId("gmail:a@example.com".into()),
            id: "m1".into(),
        };
        let m = backend.fetch_body(&key).await.unwrap();
        assert_eq!(m.body.text.as_deref(), Some("hola"));
        assert_eq!(m.body.html.as_deref(), Some("<b>grande</b>"));
        assert_eq!(m.header.subject.as_deref(), Some("Hola"));
        assert_eq!(m.attachments.len(), 1);
        assert_eq!(m.attachments[0].filename.as_deref(), Some("factura.pdf"));
        assert_eq!(m.attachments[0].size, 999);
        assert!(!seen.lock().unwrap().iter().any(|t| t.contains("pdfpart")));
        // The position in that list is the one that downloads it.
        let a = backend.fetch_attachment(&key, 0).await.unwrap();
        assert_eq!(
            (a.filename.as_deref(), a.data.as_slice()),
            (Some("factura.pdf"), &b"pdf"[..])
        );
        assert!(matches!(
            backend.fetch_attachment(&key, 1).await,
            Err(Error::NotFound)
        ));
    }

    #[tokio::test]
    async fn a_draft_is_created_replaced_found_sent_and_deleted() {
        let raw = URL_SAFE_NO_PAD.encode(
            "From: yo@example.com\r\nTo: ana@example.com\r\nBcc: luis@example.com\r\n\
             Subject: Plan\r\nReferences: <a@x> <b@x>\r\n\r\nhola",
        );
        let (backend, seen) = gmail(move |t| match t {
            "/drafts" | "/drafts/r-7" => (200, r#"{"id":"r-7","message":{"id":"m8"}}"#.into()),
            "/drafts/r-9" => (404, String::new()),
            "/drafts/r-8" => (204, String::new()),
            t if t.contains("pageToken=p2") => (
                200,
                r#"{"drafts":[{"id":"r-7","message":{"id":"m8"}}]}"#.into(),
            ),
            t if t.starts_with("/drafts?") => (
                200,
                r#"{"drafts":[{"id":"r-1","message":{"id":"m1"}}],"nextPageToken":"p2"}"#.into(),
            ),
            t if t.starts_with("/messages/m8?") => (
                200,
                format!(r#"{{"id":"m8","threadId":"t8","raw":"{raw}"}}"#),
            ),
            _ => (200, "{}".into()),
        })
        .await;
        let key = |id: &str| MessageKey {
            account: AccountId("gmail:a@example.com".into()),
            id: id.into(),
        };
        let (id, mut draft) = backend.open_draft(&key("m8")).await.unwrap();
        assert_eq!(id, "r-7");
        assert_eq!(draft.bcc[0].email, "luis@example.com");
        assert_eq!(draft.body.text.as_deref(), Some("hola"));
        assert!(draft.body.html.is_none());
        assert_eq!(draft.in_reply_to.as_deref(), Some("b@x"));
        assert_eq!(draft.thread_id.as_deref(), Some("t8"));
        let gone = backend.open_draft(&key("m9")).await;
        assert!(matches!(gone, Err(Error::NotFound)));

        // Unfinished: it can be saved, not sent.
        (draft.to, draft.bcc) = (vec![], vec![]);
        assert_eq!(backend.save_draft(None, &draft).await.unwrap(), "r-7");
        assert_eq!(
            backend.save_draft(Some("r-7"), &draft).await.unwrap(),
            "r-7"
        );
        let gone = backend.save_draft(Some("r-9"), &draft).await;
        assert!(matches!(gone, Err(Error::NotFound)));
        assert!(backend.send_draft("r-7", &draft).await.is_err());
        draft.to = vec![draft.from.clone()];
        backend.send_draft("r-7", &draft).await.unwrap();
        backend.delete_draft("r-8").await.unwrap();

        let before = seen.lock().unwrap().len();
        for bad in ["../x", "", "send?x"] {
            assert!(backend.delete_draft(bad).await.is_err(), "{bad}");
        }
        let seen = seen.lock().unwrap();
        assert_eq!(seen.len(), before);
        assert!(seen.iter().any(
            |t| t.starts_with(r#"/drafts/send{"id":"r-7","message":{"raw":""#)
                && t.ends_with(r#""threadId":"t8"}}"#)
        ));
    }

    #[tokio::test]
    async fn a_response_past_the_limit_is_not_read() {
        let (backend, _) = gmail(|_| (200, " ".repeat(MAX_RESPONSE + 1))).await;
        let result = backend.list_mailboxes().await;
        assert!(matches!(result, Err(Error::Protocol(_))));
    }

    #[tokio::test]
    async fn cursor_caducado_o_ilegible() {
        let (backend, _) = gmail(|t| match t {
            t if t.starts_with("/history?") => (404, String::new()),
            _ => (400, String::new()),
        })
        .await;
        for cursor in ["changes:1:", "full:1:vieja", "otro", "full:x:", ""] {
            let result = backend.sync(Some(&SyncCursor(cursor.into()))).await;
            assert!(matches!(result, Err(Error::CursorExpired)), "{cursor}");
        }
    }

    #[tokio::test]
    async fn labels_are_made_and_painted_only_with_what_gmail_takes() {
        let (backend, seen) = gmail(|_| {
            let label = r#"{"id":"Label_7","name":"Viajes"}"#;
            (200, label.into())
        })
        .await;
        let label = backend.create_label(" Viajes ").await.unwrap();
        assert_eq!((&*label.id, &*label.name), ("Label_7", "Viajes"));
        let color = crate::LABEL_COLORS[3];
        backend.set_label_color("Label_7", color).await.unwrap();
        backend.rename_label("Label_7", " Rutas ").await.unwrap();
        backend.delete_label("Label_7").await.unwrap();
        assert_eq!(
            *seen.lock().unwrap(),
            [
                r##"/labels{"name":"Viajes"}"##,
                r##"/labels/Label_7{"color":{"backgroundColor":"#16a766","textColor":"#ffffff"}}"##,
                r##"/labels/Label_7{"name":"Rutas"}"##,
                "/labels/Label_7",
            ]
        );
        // None of these gets to the server.
        for name in ["", "  ", "a\nb", &"x".repeat(226)] {
            assert!(backend.create_label(name).await.is_err(), "{name}");
            assert!(
                backend.rename_label("Label_7", name).await.is_err(),
                "{name}"
            );
        }
        for (id, color) in [("Label_7", "#123456"), ("../drafts", color), ("", color)] {
            assert!(backend.set_label_color(id, color).await.is_err(), "{id}");
        }
        assert!(backend.delete_label("../drafts/r-1").await.is_err());
        assert_eq!(seen.lock().unwrap().len(), 4);
    }

    #[tokio::test]
    async fn reintenta_la_cuota_pero_no_la_falta_de_permiso() {
        let quota = r#"{"error":{"errors":[{"reason":"rateLimitExceeded"}]}}"#;
        let calls = Mutex::new(0);
        let (backend, seen) = gmail(move |_| {
            let mut calls = calls.lock().unwrap();
            *calls += 1;
            match *calls {
                1 => (403, quota.into()),
                2 => (429, String::new()),
                _ => (
                    200,
                    r##"{"labels":[{"id":"INBOX","name":"INBOX"},{"id":"UNREAD","name":"UNREAD"},
                        {"id":"Label_1","name":"Facturas","color":{"textColor":"#ffffff","backgroundColor":"#16a765"}},
                        {"id":"Label_2","name":"Mala","color":{"backgroundColor":"red;x:url(//y)"}}]}"##
                        .into(),
                ),
            }
        })
        .await;
        let boxes = backend.list_mailboxes().await.unwrap();
        assert_eq!(seen.lock().unwrap().len(), 3);
        let colors: Vec<_> = boxes.iter().map(|b| b.color.as_deref()).collect();
        assert_eq!(colors, [None, Some("#16a765"), None]);
        assert_eq!(boxes.len(), 3);
        assert_eq!(boxes[0].role, Some(MailboxRole::Inbox));
        assert_eq!((&*boxes[1].id, &*boxes[1].name), ("Label_1", "Facturas"));

        let denied = r#"{"error":{"errors":[{"reason":"accessNotConfigured"}]}}"#;
        let (backend, seen) = gmail(move |_| (403, denied.into())).await;
        assert!(matches!(
            backend.list_mailboxes().await,
            Err(Error::Protocol(_))
        ));
        assert_eq!(seen.lock().unwrap().len(), 1);
    }
}
