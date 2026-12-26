//! Writing mail and saving attachments from the window. Assembly over `nido_app`.

use std::path::Path;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use nido_app::text::printable;
use nido_domain::error::Error;
use nido_domain::model::{
    Account, Address, Language, Message, MessageBody, MessageKey, OutgoingAttachment,
    OutgoingMessage,
};
use nido_domain::ports::{Contacts, MailBackend, MailDrafts, MessageStore, Outbox, Signatures};
use nido_store::Store;
use serde::{Deserialize, Serialize};

use crate::failure::Failure;
use crate::outbox::{self, Fate};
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
    /// Where the answers go, if not to the account.
    #[serde(default, rename = "replyTo")]
    reply_to: String,
    subject: String,
    text: String,
    /// What was written with its formatting, if it has any.
    html: Option<String>,
    files: Vec<File>,
    /// The signature that goes under what was written, by id. Not the text: that is read from the
    /// database. A draft opened again has it in its text already, and this is `None`.
    #[serde(default)]
    signature: Option<i64>,
}

/// `a@b.c, Name <d@e.f>` as addresses. Display names are dropped.
fn addresses(list: &str) -> impl Iterator<Item = Result<Address, Failure>> {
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
                return Err("badAddress".into());
            }
            Ok(Address {
                name: None,
                email: email.into(),
            })
        })
}

/// What is typed in a recipient field is matched against at most this many characters.
const MAX_CONTACT_QUERY: usize = 100;
/// Suggestions shown at once.
const MAX_CONTACTS: usize = 6;

#[derive(Serialize)]
pub struct Contact {
    name: Option<String>,
    email: String,
}

/// Addresses the account has dealt with that match `text`, to suggest as recipients. Only those
/// the recipient fields would take as they are, and without hidden characters.
pub fn contacts(store: &Store, account: &str, text: &str) -> Result<Vec<Contact>, Failure> {
    let account = account_of(store, account)?;
    let text: String = printable(text).chars().take(MAX_CONTACT_QUERY).collect();
    Ok(store
        .contacts(&account.id, &text, MAX_CONTACTS)?
        .into_iter()
        .filter(|a| matches!(addresses(&a.email).collect::<Vec<_>>().as_slice(), [Ok(_)]))
        .map(|a| Contact {
            name: a.name.map(|n| printable(&n)).filter(|n| !n.is_empty()),
            email: printable(&a.email),
        })
        .collect())
}

/// A message with only what was written; the rest is set by who calls.
fn written(from: Address, text: String) -> OutgoingMessage {
    OutgoingMessage {
        from,
        to: vec![],
        cc: vec![],
        bcc: vec![],
        reply_to: vec![],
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
/// A word nobody writes by chance, to hold a place in the HTML and to name a picture in the
/// message; it only has to be different in every message.
fn content_id() -> String {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_nanos());
    format!("nidopicture{now:x}")
}

async fn outgoing(
    store: &Store,
    draft: Draft,
    finished: bool,
    language: Language,
) -> Result<(Account, Backend, OutgoingMessage), Failure> {
    let account = account_of(store, &draft.account)?;
    let list = |field: &str| -> Result<Vec<Address>, Failure> {
        addresses(field).filter(|a| finished || a.is_ok()).collect()
    };
    let (to, cc, bcc) = (list(&draft.to)?, list(&draft.cc)?, list(&draft.bcc)?);
    let reply_to = list(&draft.reply_to)?;
    if finished && to.is_empty() {
        return Err("noRecipient".into());
    }
    let mut files = Vec::new();
    let mut total = 0;
    for file in draft.files {
        let data = STANDARD.decode(&file.data).map_err(|_| "unreadableFile")?;
        total += data.len();
        if total > MAX_FILES {
            return Err("filesTooLarge".into());
        }
        files.push(OutgoingAttachment {
            filename: file.name,
            content_type: file.content_type,
            data,
            content_id: None,
        });
    }
    let backend = backend_of(store, &account.id.0)?;
    let from = Address {
        name: store.sender_name(&account.id)?,
        email: account.email.clone(),
    };
    let key = |id: String| MessageKey {
        account: account.id.clone(),
        id,
    };
    let signature = match draft.signature {
        Some(id) => Some(
            store
                .signature(&account.id, id)?
                .ok_or("unknownSignature")?,
        ),
        None => None,
    };
    // The picture of the signature goes in what is sent, not in a draft: a draft opened again is
    // edited as text and would lose it.
    let picture = match &signature {
        Some(s) if finished && s.image => store.signature_image(&account.id, s.id)?,
        _ => None,
    };
    let place = picture.as_ref().map(|_| content_id());
    let (text, html) = match &signature {
        Some(signature) => nido_app::signatures::signed(
            &draft.text,
            draft.html.as_deref(),
            signature,
            place.as_deref(),
        ),
        None => (draft.text, draft.html),
    };
    let html = html.as_deref();
    let alone = |from| {
        let mut message = written(from, text.clone());
        message.body.html = html.and_then(nido_app::format::to_send);
        message
    };
    let mut message = match draft.mode {
        Mode::New => alone(from),
        Mode::Reply { id } => {
            // A reply quotes the message: the original attachments are not needed.
            let original = nido_app::read::read_message(&backend, store, &key(id)).await?;
            let original = Message {
                header: original.header,
                body: original.body,
                attachments: vec![],
            };
            nido_app::compose::reply(&original, from, &text, html, language)?
        }
        Mode::Forward { id } => {
            let original = backend.fetch_message(&key(id)).await?;
            // The recipients are set below.
            nido_app::compose::forward(&original, from.clone(), from, &text, html, language)
        }
        Mode::ForwardAttached { id } => {
            let original = backend.fetch_original(&key(id)).await?;
            OutgoingMessage {
                attachments: vec![OutgoingAttachment {
                    filename: original.filename.unwrap_or_else(|| "message.eml".into()),
                    content_type: original.content_type,
                    data: original.data,
                    content_id: None,
                }],
                ..alone(from)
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
            ..alone(from)
        },
    };
    // What the person sees in the form is what is sent.
    (message.to, message.cc, message.bcc) = (to, cc, bcc);
    message.reply_to = reply_to;
    message.subject = draft.subject;
    if let (Some(image), Some(place)) = (&picture, &place)
        && let Some(html) = message.body.html.take()
    {
        // Without a way to show it, the message goes without the picture.
        let id = format!("{place}@nido");
        match nido_app::signatures::embed(&html, place, &id, image) {
            Some((html, file)) => {
                message.body.html = Some(html);
                message.attachments.push(file);
            }
            None => message.body.html = Some(nido_app::signatures::without_place(&html, place)),
        }
    }
    message.attachments.extend(files);
    Ok((account, backend, message))
}

/// Sends it, as the final version of the draft `saved` if there is one. Without a connection it
/// waits in the outbox. `replaces`: the message of the outbox it was opened from. `hold`: it is
/// not sent: it waits, held, for the window to release it or take it back.
pub async fn send(
    store: &Store,
    draft: Draft,
    saved: Option<&str>,
    replaces: Option<i64>,
    hold: bool,
    language: Language,
) -> Result<Fate, Failure> {
    let (account, backend, message) = outgoing(store, draft, true, language).await?;
    if hold {
        return outbox::hold(store, &account, &message, saved, replaces).await;
    }
    outbox::send(store, &backend, &account, &message, saved, replaces).await
}

/// Keeps the form in Gmail, over the draft `saved` if there is one. Returns the id of the draft.
pub async fn save_draft(
    store: &Store,
    draft: Draft,
    saved: Option<&str>,
    language: Language,
) -> Result<String, Failure> {
    let (_, backend, message) = outgoing(store, draft, false, language).await?;
    let result = match backend.save_draft(saved, &message).await {
        // Deleted or sent from elsewhere: what is being written is kept all the same.
        Err(Error::NotFound) if saved.is_some() => backend.save_draft(None, &message).await,
        other => other,
    };
    result.map_err(Failure::from)
}

pub async fn delete_draft(store: &Store, account: &str, id: &str) -> Result<(), Failure> {
    let account = account_of(store, account)?;
    match backend_of(store, &account.id.0)?.delete_draft(id).await {
        Ok(()) | Err(Error::NotFound) => Ok(()),
        Err(e) => Err(e.into()),
    }
}

/// Longest sender name, in characters.
const MAX_SENDER_NAME: usize = 100;

pub fn sender_name(store: &Store, account: &str) -> Result<String, Failure> {
    let account = account_of(store, account)?;
    let name = store.sender_name(&account.id)?;
    Ok(name.unwrap_or_default())
}

/// Returns the name as it was kept: without hidden characters nor spaces around. Empty: none.
pub fn set_sender_name(store: &Store, account: &str, name: &str) -> Result<String, Failure> {
    let account = account_of(store, account)?;
    let name = plain_name(name)?;
    store.set_sender_name(&account.id, (!name.is_empty()).then_some(&name))?;
    Ok(name)
}

fn plain_name(name: &str) -> Result<String, Failure> {
    let name = printable(name).trim().to_owned();
    if name.chars().count() > MAX_SENDER_NAME {
        return Err("nameTooLong".into());
    }
    Ok(name)
}

/// `account`: its id, or its address as the sidebar shows it.
pub(crate) fn account_of(store: &Store, account: &str) -> Result<Account, Failure> {
    let accounts = store.accounts()?;
    accounts
        .into_iter()
        .find(|a| a.id.0 == account || printable(&a.email) == account)
        .ok_or_else(|| "unknownAccount".into())
}

/// A draft as the form takes it.
#[derive(Serialize)]
pub struct OpenDraft {
    /// `None`: it is not in Gmail yet.
    id: Option<String>,
    /// It has formatting that nido cannot edit, which saving it from here would lose.
    formatted: bool,
    draft: Draft,
}

pub async fn open_draft(store: &Store, key: &MessageKey) -> Result<OpenDraft, Failure> {
    let backend = backend_of(store, &key.account.0)?;
    let (id, m) = backend.open_draft(key).await.map_err(|e| match e {
        Error::NotFound => Failure::from("draftChanged"),
        e => e.into(),
    })?;
    // Written here, it would go out as it was when it was sent.
    let drafts = store.waiting()?.into_iter().map(|w| w.delivery.draft);
    if drafts.flatten().any(|draft| draft == id) {
        return Err("inOutbox".into());
    }
    Ok(as_form(Some(id), key.account.0.clone(), m))
}

pub fn as_form(id: Option<String>, account: String, m: OutgoingMessage) -> OpenDraft {
    let list = |all: &[Address]| {
        let emails: Vec<_> = all.iter().map(|a| a.email.as_str()).collect();
        emails.join(", ")
    };
    // What the HTML showed from inside (the picture of a signature) is not there to edit, and
    // missing it is no loss of formatting that the person should be told about.
    let html = m
        .attachments
        .iter()
        .filter_map(|a| a.content_id.as_deref())
        .fold(m.body.html.clone(), |html, id| {
            html.map(|h| nido_app::signatures::without_picture(&h, id))
        });
    let written = html.as_deref().map(nido_app::format::editable);
    OpenDraft {
        id,
        formatted: written.as_ref().is_some_and(|w| w.lossy),
        draft: Draft {
            account,
            mode: Mode::Draft {
                in_reply_to: m.in_reply_to,
                references: m.references,
                thread_id: m.thread_id,
            },
            to: list(&m.to),
            cc: list(&m.cc),
            bcc: list(&m.bcc),
            reply_to: list(&m.reply_to),
            subject: m.subject,
            text: m.body.text.unwrap_or_default().replace("\r\n", "\n"),
            html: written.and_then(|w| w.html),
            // What the HTML showed from inside (the picture of a signature) is not a file to keep.
            files: m
                .attachments
                .into_iter()
                .filter(|a| a.content_id.is_none())
                .map(|a| File {
                    name: a.filename,
                    content_type: nido_app::compose::sendable(&a.content_type),
                    data: STANDARD.encode(a.data),
                })
                .collect(),
            signature: None,
        },
    }
}

/// Downloads attachment number `index` of a message into `dir`, or the whole message as it was
/// received, without an `index`. Returns the name it was saved as.
pub async fn save_attachment(
    store: &Store,
    key: &MessageKey,
    index: Option<usize>,
    dir: &Path,
) -> Result<String, Failure> {
    let backend = backend_of(store, &key.account.0)?;
    let attachment = if let Some(index) = index {
        let listed = store
            .body(key)?
            .and_then(|m| m.attachments.into_iter().nth(index));
        let attachment = nido_app::read::read_attachment(&backend, key, index).await?;
        // A list kept by an older version may be numbered differently: never save another file.
        if listed.is_some_and(|l| l.filename != attachment.filename) {
            return Err("attachmentsChanged".into());
        }
        attachment
    } else {
        backend.fetch_original(key).await?
    };
    let path = nido_app::attachments::save_attachment(dir, &attachment)?;
    Ok(printable(
        &path.file_name().unwrap_or_default().to_string_lossy(),
    ))
}

#[cfg(test)]
mod tests {
    use super::{Mode, addresses, as_form, plain_name, written};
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
    fn a_draft_reaches_the_window_clean_and_says_what_it_loses() {
        let open = |html: &str| {
            let from = Address {
                name: None,
                email: "a@x.com".into(),
            };
            let mut m = written(from, "x".into());
            m.body.html = Some(html.into());
            let form = as_form(None, "a".into(), m);
            (form.draft.html, form.formatted)
        };
        assert_eq!(open("<div>x</div>"), (None, false));
        assert_eq!(
            open("<b onclick=evil()>x</b><script>evil()</script>"),
            (Some("<b>x</b>".into()), false)
        );
        assert_eq!(open("<img src=https://t.example/p.gif>x"), (None, true));
    }

    #[test]
    fn the_picture_of_a_signature_is_not_given_back_as_a_file() {
        let mut m = written(
            Address {
                name: None,
                email: "a@x.com".into(),
            },
            "hola".into(),
        );
        m.attachments = vec![
            nido_domain::model::OutgoingAttachment {
                filename: "signature.png".into(),
                content_type: "image/png".into(),
                data: vec![1],
                content_id: Some("pic@nido".into()),
            },
            nido_domain::model::OutgoingAttachment {
                filename: "nota.txt".into(),
                content_type: "text/plain".into(),
                data: vec![2],
                content_id: None,
            },
        ];
        m.body.html =
            Some(r#"<div><b>Hola</b></div><div><img src="cid:pic@nido" alt=""></div>"#.into());
        let form = as_form(None, "a".into(), m);
        let names: Vec<_> = form.draft.files.iter().map(|f| f.name.as_str()).collect();
        assert_eq!(names, ["nota.txt"]);
        // Nor does the picture count as formatting that the editor loses.
        assert!(!form.formatted);
        assert!(!form.draft.html.unwrap().contains("<img"));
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
