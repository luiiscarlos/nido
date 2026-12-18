//! Writing mail and saving attachments from the window. Assembly over `nido_app`.

use std::path::Path;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use nido_app::text::printable;
use nido_domain::error::Error;
use nido_domain::model::{
    Account, Address, Message, MessageBody, MessageKey, OutgoingAttachment, OutgoingMessage,
};
use nido_domain::ports::{MailBackend, MailDrafts, MailSender, MessageStore};
use nido_store::Store;
use serde::{Deserialize, Serialize};

use crate::session::{Backend, backend_of};

/// Gmail takes 25 MiB and attachments grow by a third when encoded.
const MAX_FILES: usize = 18 << 20;

#[derive(Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Mode {
    New,
    Reply {
        id: String,
    },
    Forward {
        id: String,
    },
    /// The original goes whole, as a file.
    ForwardAttached {
        id: String,
    },
    /// A draft opened again: its text already has what it quotes, so only the thread is needed.
    Draft {
        in_reply_to: Option<String>,
        references: Vec<String>,
        thread_id: Option<String>,
    },
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct File {
    name: String,
    content_type: String,
    /// Base64.
    data: String,
}

#[derive(Serialize, Deserialize)]
pub struct Draft {
    /// Id of the account, or its address as the sidebar shows it.
    account: String,
    mode: Mode,
    to: String,
    cc: String,
    bcc: String,
    subject: String,
    text: String,
    files: Vec<File>,
}

/// `a@b.c, Name <d@e.f>` as addresses. Display names are dropped.
fn addresses(list: &str) -> impl Iterator<Item = Result<Address, String>> {
    list.split([',', ';'])
        .map(str::trim)
        .filter(|item| !item.is_empty())
        .map(|item| {
            let email = match item.rsplit_once('<') {
                Some((_, rest)) => rest.strip_suffix('>').unwrap_or(""),
                None => item,
            };
            let valid = email
                .split_once('@')
                .is_some_and(|(user, domain)| !user.is_empty() && !domain.is_empty())
                && !email.chars().any(|c| c.is_whitespace() || c.is_control());
            if !valid {
                return Err("hay una dirección que no es válida".to_owned());
            }
            Ok(Address {
                name: None,
                email: email.into(),
            })
        })
}

/// A message with only what was written; the rest is set by who calls.
fn written(from: Address, text: String) -> OutgoingMessage {
    OutgoingMessage {
        from,
        to: vec![],
        cc: vec![],
        bcc: vec![],
        subject: String::new(),
        body: MessageBody {
            text: Some(text),
            html: None,
        },
        in_reply_to: None,
        references: vec![],
        thread_id: None,
        attachments: vec![],
    }
}

/// The message the form describes, and where it goes. `finished`: it is about to be sent, so it
/// needs a recipient and every address must be right; a draft leaves out the ones half written.
async fn outgoing(
    store: &Store,
    draft: Draft,
    finished: bool,
) -> Result<(Backend, OutgoingMessage), String> {
    let text = |e: Error| e.to_string();
    let account = account_of(store, &draft.account)?;
    let list = |field: &str| -> Result<Vec<Address>, String> {
        addresses(field).filter(|a| finished || a.is_ok()).collect()
    };
    let (to, cc, bcc) = (list(&draft.to)?, list(&draft.cc)?, list(&draft.bcc)?);
    if finished && to.is_empty() {
        return Err("falta el destinatario".into());
    }
    let mut files = Vec::new();
    let mut total = 0;
    for file in draft.files {
        let data = STANDARD
            .decode(&file.data)
            .map_err(|_| "no se pudo leer un adjunto")?;
        total += data.len();
        if total > MAX_FILES {
            return Err("los adjuntos pasan de 18 MB".into());
        }
        files.push(OutgoingAttachment {
            filename: file.name,
            content_type: file.content_type,
            data,
        });
    }
    let backend = backend_of(store, &account.id.0)?;
    let from = Address {
        name: store.sender_name(&account.id).map_err(text)?,
        email: account.email.clone(),
    };
    let key = |id: String| MessageKey {
        account: account.id.clone(),
        id,
    };
    let mut message = match draft.mode {
        Mode::New => written(from, draft.text),
        Mode::Reply { id } => {
            // A reply quotes the text: the original attachments are not needed.
            let original = nido_app::read::read_message(&backend, store, &key(id))
                .await
                .map_err(text)?;
            let original = Message {
                header: original.header,
                body: original.body,
                attachments: vec![],
            };
            nido_app::compose::reply(&original, from, &draft.text).map_err(text)?
        }
        Mode::Forward { id } => {
            let original = backend.fetch_message(&key(id)).await.map_err(text)?;
            // The recipients are set below.
            nido_app::compose::forward(&original, from.clone(), from, &draft.text)
        }
        Mode::ForwardAttached { id } => {
            let original = backend.fetch_original(&key(id)).await.map_err(text)?;
            OutgoingMessage {
                attachments: vec![OutgoingAttachment {
                    filename: original.filename.unwrap_or_else(|| "mensaje.eml".into()),
                    content_type: original.content_type,
                    data: original.data,
                }],
                ..written(from, draft.text)
            }
        }
        Mode::Draft {
            in_reply_to,
            references,
            thread_id,
        } => OutgoingMessage {
            in_reply_to,
            references,
            thread_id,
            ..written(from, draft.text)
        },
    };
    // What the person sees in the form is what is sent.
    (message.to, message.cc, message.bcc) = (to, cc, bcc);
    message.subject = draft.subject;
    message.attachments.extend(files);
    Ok((backend, message))
}

/// Sends it, as the final version of the draft `saved` if there is one. `false`: that draft is no
/// longer in Gmail and nothing was sent.
pub async fn send(store: &Store, draft: Draft, saved: Option<&str>) -> Result<bool, String> {
    let (backend, message) = outgoing(store, draft, true).await?;
    let sent = match saved {
        Some(id) => backend.send_draft(id, &message).await,
        None => backend.send(&message).await,
    };
    match sent {
        Ok(()) => Ok(true),
        Err(Error::NotFound) if saved.is_some() => Ok(false),
        Err(e) => {
            let unsure = matches!(&e, Error::Network(_))
                || matches!(&e, Error::Protocol(m) if m.contains("HTTP 5"));
            Err(if unsure {
                format!(
                    "{e}. Puede que el mensaje haya salido: mira en Enviados antes de reintentar"
                )
            } else {
                e.to_string()
            })
        }
    }
}

/// Keeps the form in Gmail, over the draft `saved` if there is one. Returns the id of the draft.
pub async fn save_draft(
    store: &Store,
    draft: Draft,
    saved: Option<&str>,
) -> Result<String, String> {
    let (backend, message) = outgoing(store, draft, false).await?;
    let result = match backend.save_draft(saved, &message).await {
        // Deleted or sent from elsewhere: what is being written is kept all the same.
        Err(Error::NotFound) if saved.is_some() => backend.save_draft(None, &message).await,
        other => other,
    };
    result.map_err(|e| e.to_string())
}

pub async fn delete_draft(store: &Store, account: &str, id: &str) -> Result<(), String> {
    let account = account_of(store, account)?;
    match backend_of(store, &account.id.0)?.delete_draft(id).await {
        Ok(()) | Err(Error::NotFound) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

/// Longest sender name, in characters.
const MAX_SENDER_NAME: usize = 100;

pub fn sender_name(store: &Store, account: &str) -> Result<String, String> {
    let account = account_of(store, account)?;
    let name = store.sender_name(&account.id).map_err(|e| e.to_string())?;
    Ok(name.unwrap_or_default())
}

/// Returns the name as it was kept: without hidden characters nor spaces around. Empty: none.
pub fn set_sender_name(store: &Store, account: &str, name: &str) -> Result<String, String> {
    let account = account_of(store, account)?;
    let name = plain_name(name)?;
    store
        .set_sender_name(&account.id, (!name.is_empty()).then_some(&name))
        .map_err(|e| e.to_string())?;
    Ok(name)
}

fn plain_name(name: &str) -> Result<String, String> {
    let name = printable(name).trim().to_owned();
    if name.chars().count() > MAX_SENDER_NAME {
        return Err("el nombre es demasiado largo".into());
    }
    Ok(name)
}

/// `account`: its id, or its address as the sidebar shows it.
fn account_of(store: &Store, account: &str) -> Result<Account, String> {
    let accounts = store.accounts().map_err(|e| e.to_string())?;
    accounts
        .into_iter()
        .find(|a| a.id.0 == account || printable(&a.email) == account)
        .ok_or_else(|| "cuenta desconocida".into())
}

/// A draft as the form takes it.
#[derive(Serialize)]
pub struct OpenDraft {
    id: String,
    /// It has formatting, which saving it from here would lose.
    formatted: bool,
    draft: Draft,
}

pub async fn open_draft(store: &Store, key: &MessageKey) -> Result<OpenDraft, String> {
    let backend = backend_of(store, &key.account.0)?;
    let (id, m) = backend.open_draft(key).await.map_err(|e| match e {
        Error::NotFound => {
            "este borrador ha cambiado o ya no está; sincroniza y ábrelo otra vez".into()
        }
        e => e.to_string(),
    })?;
    let list = |all: &[Address]| {
        let emails: Vec<_> = all.iter().map(|a| a.email.as_str()).collect();
        emails.join(", ")
    };
    Ok(OpenDraft {
        id,
        formatted: m.body.html.is_some(),
        draft: Draft {
            account: key.account.0.clone(),
            mode: Mode::Draft {
                in_reply_to: m.in_reply_to,
                references: m.references,
                thread_id: m.thread_id,
            },
            to: list(&m.to),
            cc: list(&m.cc),
            bcc: list(&m.bcc),
            subject: m.subject,
            text: m.body.text.unwrap_or_default().replace("\r\n", "\n"),
            files: m
                .attachments
                .into_iter()
                .map(|a| File {
                    name: a.filename,
                    content_type: nido_app::compose::sendable(&a.content_type),
                    data: STANDARD.encode(a.data),
                })
                .collect(),
        },
    })
}

/// Downloads attachment number `index` of a message into `dir`. Returns the name it was saved as.
pub async fn save_attachment(
    store: &Store,
    key: &MessageKey,
    index: usize,
    dir: &Path,
) -> Result<String, String> {
    let backend = backend_of(store, &key.account.0)?;
    let listed = store
        .body(key)
        .map_err(|e| e.to_string())?
        .and_then(|m| m.attachments.into_iter().nth(index));
    let attachment = nido_app::read::read_attachment(&backend, key, index)
        .await
        .map_err(|e| e.to_string())?;
    // A list kept by an older version may be numbered differently: never save another file.
    if listed.is_some_and(|l| l.filename != attachment.filename) {
        return Err(
            "la lista de adjuntos no coincide con la de Gmail; no se ha guardado nada".into(),
        );
    }
    let path =
        nido_app::attachments::save_attachment(dir, &attachment).map_err(|e| e.to_string())?;
    Ok(printable(
        &path.file_name().unwrap_or_default().to_string_lossy(),
    ))
}

#[cfg(test)]
mod tests {
    use super::{Mode, addresses, plain_name};
    use nido_domain::model::Address;

    #[test]
    fn the_window_gets_and_returns_the_thread_of_a_draft() {
        let json = r#"{"kind":"draft","inReplyTo":"a@x","references":["a@x"],"threadId":"t1"}"#;
        let mode: Mode = serde_json::from_str(json).unwrap();
        assert_eq!(serde_json::to_string(&mode).unwrap(), json);
        let json = r#"{"kind":"forwardAttached","id":"m1"}"#;
        assert!(serde_json::from_str::<Mode>(json).is_ok());
    }

    #[test]
    fn a_sender_name_is_one_short_visible_line() {
        assert_eq!(plain_name("  Ana\r\n\u{202e} Gil ").unwrap(), "Ana Gil");
        assert_eq!(plain_name(" \u{200b} ").unwrap(), "");
        assert!(plain_name(&"ñ".repeat(100)).is_ok());
        assert!(plain_name(&"ñ".repeat(101)).is_err());
    }

    #[test]
    fn addresses_are_parsed_or_refused() {
        let addresses = |list| addresses(list).collect::<Result<Vec<Address>, _>>();
        let ok = addresses("a@x.com, Ana <b@y.com>; ").unwrap();
        let emails: Vec<_> = ok.iter().map(|a| a.email.as_str()).collect();
        assert_eq!(emails, ["a@x.com", "b@y.com"]);
        assert!(addresses("").unwrap().is_empty());
        for bad in [
            "nope",
            "a@",
            "a b@x.com",
            "a@x.com
Bcc: z@z.com",
            "Ana <b@y.com",
        ] {
            assert!(addresses(bad).is_err(), "{bad}");
        }
    }
}
