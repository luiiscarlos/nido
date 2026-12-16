//! Writing mail and saving attachments from the window. Assembly over `nido_app`.

use std::path::Path;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use nido_app::text::printable;
use nido_domain::error::Error;
use nido_domain::model::{
    Address, Message, MessageBody, MessageKey, OutgoingAttachment, OutgoingMessage,
};
use nido_domain::ports::{MailBackend, MailSender, MessageStore};
use nido_store::Store;
use serde::Deserialize;

use crate::session::backend_of;

/// Gmail takes 25 MiB and attachments grow by a third when encoded.
const MAX_FILES: usize = 18 << 20;

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Mode {
    New,
    Reply { id: String },
    Forward { id: String },
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct File {
    name: String,
    content_type: String,
    /// Base64.
    data: String,
}

#[derive(Deserialize)]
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
fn addresses(list: &str) -> Result<Vec<Address>, String> {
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
        .collect()
}

pub async fn send(store: &Store, draft: Draft) -> Result<(), String> {
    let text = |e: Error| e.to_string();
    let accounts = store.accounts().map_err(text)?;
    let account = accounts
        .into_iter()
        .find(|a| a.id.0 == draft.account || printable(&a.email) == draft.account)
        .ok_or("cuenta desconocida")?;
    let (to, cc, bcc) = (
        addresses(&draft.to)?,
        addresses(&draft.cc)?,
        addresses(&draft.bcc)?,
    );
    let Some(first) = to.first().cloned() else {
        return Err("falta el destinatario".into());
    };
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
        name: None,
        email: account.email.clone(),
    };
    let key = |id: String| MessageKey {
        account: account.id.clone(),
        id,
    };
    let mut message = match draft.mode {
        Mode::New => OutgoingMessage {
            from,
            to: vec![],
            cc: vec![],
            bcc: vec![],
            subject: String::new(),
            body: MessageBody {
                text: Some(draft.text),
                html: None,
            },
            in_reply_to: None,
            references: vec![],
            attachments: vec![],
        },
        Mode::Reply { id } => {
            // A reply quotes the text: the original attachments are not needed.
            let original = backend.fetch_body(&key(id)).await.map_err(text)?;
            let original = Message {
                header: original.header,
                body: original.body,
                attachments: vec![],
            };
            nido_app::compose::reply(&original, from, &draft.text).map_err(text)?
        }
        Mode::Forward { id } => {
            let original = backend.fetch_message(&key(id)).await.map_err(text)?;
            nido_app::compose::forward(&original, from, first, &draft.text)
        }
    };
    // What the person sees in the form is what is sent.
    (message.to, message.cc, message.bcc) = (to, cc, bcc);
    message.subject = draft.subject;
    message.attachments.extend(files);
    backend.send(&message).await.map_err(|e| {
        let unsure = matches!(&e, Error::Network(_))
            || matches!(&e, Error::Protocol(m) if m.contains("HTTP 5"));
        if unsure {
            format!("{e}. Puede que el mensaje haya salido: mira en Enviados antes de reintentar")
        } else {
            e.to_string()
        }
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
    use super::addresses;

    #[test]
    fn addresses_are_parsed_or_refused() {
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
