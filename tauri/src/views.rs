//! What the window shows: DTOs for the views and the conversation list. Thin conversion only; text
//! that comes from outside (senders, subjects, snippets) is cleaned here, once, before it leaves Rust.

use nido_app::text::{body_text, printable, sanitize_html};
use nido_domain::model::{
    Address, MailboxRole, MessageHeader, Scope, SmartMailbox, StoredMessage, ThreadSummary,
};
use serde::Serialize;

/// Conversations per page (the store caps it too).
pub const PAGE: usize = 50;

/// The views of the sidebar, in order: id used by the window, label, and what they list.
const VIEWS: [(&str, &str, Scope); 7] = [
    (
        "inbox",
        "Bandeja de entrada",
        Scope::Smart(SmartMailbox::Role(MailboxRole::Inbox)),
    ),
    ("unread", "Sin leer", Scope::Smart(SmartMailbox::Unread)),
    ("starred", "Destacados", Scope::Smart(SmartMailbox::Starred)),
    (
        "sent",
        "Enviados",
        Scope::Smart(SmartMailbox::Role(MailboxRole::Sent)),
    ),
    (
        "drafts",
        "Borradores",
        Scope::Smart(SmartMailbox::Role(MailboxRole::Drafts)),
    ),
    (
        "archive",
        "Archivados",
        Scope::Smart(SmartMailbox::Role(MailboxRole::Archive)),
    ),
    (
        "trash",
        "Papelera",
        Scope::Smart(SmartMailbox::Role(MailboxRole::Trash)),
    ),
];

#[derive(Serialize)]
pub struct ViewDto {
    pub id: &'static str,
    pub name: &'static str,
    pub unread: usize,
}

pub fn view_ids() -> impl Iterator<Item = (&'static str, &'static str, &'static Scope)> {
    VIEWS.iter().map(|(id, name, scope)| (*id, *name, scope))
}

/// The ids among `ids` that the person may hide: known views other than the inbox, each once and
/// in sidebar order. What comes from the window or from the database goes through here.
pub fn hideable<'a>(ids: impl IntoIterator<Item = &'a str>) -> Vec<&'static str> {
    let ids: Vec<&str> = ids.into_iter().collect();
    VIEWS
        .iter()
        .map(|(id, ..)| *id)
        .filter(|id| *id != "inbox" && ids.contains(id))
        .collect()
}

/// The scope of a view id from the window; `None` if it is not one of ours.
pub fn scope_of(id: &str) -> Option<&'static Scope> {
    VIEWS
        .iter()
        .find(|(v, ..)| *v == id)
        .map(|(_, _, scope)| scope)
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ThreadDto {
    /// Account and thread together make the identity: a thread id is only unique per account.
    pub account: String,
    pub id: String,
    /// Id of the latest message: opens a search result that is not in the local copy.
    pub message: String,
    pub from: String,
    pub subject: String,
    pub snippet: String,
    /// Unix seconds of the latest message.
    pub date: Option<i64>,
    pub messages: usize,
    pub unread: usize,
    pub starred: bool,
}

#[derive(Serialize)]
pub struct ThreadsPage {
    pub pinned: Vec<ThreadDto>,
    pub threads: Vec<ThreadDto>,
    /// `true` if there may be more after this page.
    pub more: bool,
}

pub fn thread_dto(t: &ThreadSummary) -> ThreadDto {
    let from = t.latest.from.as_ref().map_or(String::new(), |a| {
        printable(
            a.name
                .as_deref()
                .filter(|n| !n.trim().is_empty())
                .unwrap_or(&a.email),
        )
    });
    ThreadDto {
        account: t.latest.key.account.0.clone(),
        id: t.id.clone(),
        message: t.latest.key.id.clone(),
        from,
        subject: printable(t.latest.subject.as_deref().unwrap_or("(sin asunto)")),
        snippet: printable(t.latest.snippet.as_deref().unwrap_or("")),
        date: t.latest.date,
        messages: t.messages,
        unread: t.unread,
        starred: t.latest.flags.flagged,
    }
}

#[derive(Serialize, Debug, PartialEq)]
pub struct AttachmentDto {
    pub name: String,
    pub kind: String,
    pub size: usize,
}

/// One message of an open conversation. The body is only there if it was kept locally.
#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MessageDto {
    pub id: String,
    pub from: String,
    pub to: Vec<String>,
    pub date: Option<i64>,
    pub subject: String,
    pub snippet: String,
    pub unread: bool,
    pub text: Option<String>,
    /// Already sanitised (`sanitize_html`): safe to show inside a sandboxed frame.
    pub html: Option<String>,
    /// The message has images that were left out.
    pub blocked_images: bool,
    pub attachments: Vec<AttachmentDto>,
}

fn who(a: &Address) -> String {
    let name = a.name.as_deref().map(str::trim).filter(|n| !n.is_empty());
    printable(&match name {
        Some(name) => format!("{name} <{}>", a.email),
        None => a.email.clone(),
    })
}

pub fn message_dto(h: &MessageHeader, body: Option<&StoredMessage>, images: bool) -> MessageDto {
    let raw = body.and_then(|b| b.body.html.as_deref());
    MessageDto {
        id: h.key.id.clone(),
        from: h.from.as_ref().map(who).unwrap_or_default(),
        to: h.to.iter().map(who).collect(),
        date: h.date,
        subject: printable(h.subject.as_deref().unwrap_or("(sin asunto)")),
        snippet: printable(h.snippet.as_deref().unwrap_or("")),
        unread: !h.flags.seen,
        text: body.and_then(|b| b.body.text.as_deref()).map(body_text),
        html: raw.map(|html| sanitize_html(html, images)),
        blocked_images: !images
            && raw.is_some_and(|html| sanitize_html(html, true).contains("src=\"https://")),
        attachments: body.map_or(vec![], |b| {
            b.attachments
                .iter()
                .map(|a| AttachmentDto {
                    name: printable(a.filename.as_deref().unwrap_or("(sin nombre)")),
                    kind: printable(&a.content_type),
                    size: a.size,
                })
                .collect()
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use nido_domain::model::{AccountId, Address, Flags, MessageHeader, MessageKey};

    fn summary(from: Option<Address>, subject: Option<&str>) -> ThreadSummary {
        ThreadSummary {
            id: "t1".into(),
            latest: MessageHeader {
                key: MessageKey {
                    account: AccountId("a".into()),
                    id: "m1".into(),
                },
                mailboxes: vec![],
                message_id: None,
                references: vec![],
                subject: subject.map(Into::into),
                from,
                to: vec![],
                cc: vec![],
                date: Some(5),
                flags: Flags {
                    flagged: true,
                    ..Flags::default()
                },
                thread_id: Some("t1".into()),
                snippet: Some("hola\u{202e}".into()),
                size: None,
            },
            messages: 3,
            unread: 1,
            participants: vec![],
        }
    }

    #[test]
    fn it_cleans_outside_text_and_picks_the_name_or_the_address() {
        let named = Address {
            name: Some("Ana\u{202e}".into()),
            email: "ana@x.com".into(),
        };
        let dto = thread_dto(&summary(Some(named), Some("Asunto\u{1b}[31m")));
        assert_eq!(dto.from, "Ana");
        assert_eq!(dto.subject, "Asunto[31m");
        assert_eq!(dto.snippet, "hola");
        assert!(dto.starred && dto.unread == 1 && dto.messages == 3);

        let bare = Address {
            name: Some("  ".into()),
            email: "b@x.com".into(),
        };
        assert_eq!(thread_dto(&summary(Some(bare), None)).from, "b@x.com");
        assert_eq!(thread_dto(&summary(None, None)).subject, "(sin asunto)");
    }

    #[test]
    fn only_our_view_ids_are_accepted() {
        assert_eq!(
            hideable(["trash", "inbox", "../x", "sent", "trash"]),
            ["sent", "trash"]
        );
        assert!(scope_of("inbox").is_some());
        assert!(scope_of("trash").is_some());
        assert!(scope_of("../x").is_none());
        assert!(scope_of("").is_none());
    }

    #[test]
    fn a_message_without_a_kept_body_still_shows_its_header() {
        let t = summary(None, Some("Hola"));
        let dto = message_dto(&t.latest, None, false);
        assert_eq!(dto.subject, "Hola");
        assert!(dto.text.is_none() && dto.html.is_none() && dto.attachments.is_empty());
    }

    #[test]
    fn the_body_is_cleaned_and_the_html_sanitised() {
        use nido_domain::model::{AttachmentInfo, MessageBody};
        let t = summary(None, Some("Hola"));
        let stored = StoredMessage {
            header: t.latest.clone(),
            body: MessageBody {
                text: Some("a\u{202e}b\r\nc".into()),
                html: Some("<p>x</p><script>alert(1)</script>".into()),
            },
            attachments: vec![AttachmentInfo {
                filename: Some("f\u{202e}.txt".into()),
                content_type: "text/plain".into(),
                size: 3,
            }],
        };
        let dto = message_dto(&t.latest, Some(&stored), false);
        assert_eq!(dto.text.as_deref(), Some("ab\nc"));
        assert_eq!(dto.html.as_deref(), Some("<p>x</p>"));
        assert_eq!(dto.attachments[0].name, "f.txt");
        assert_eq!(dto.attachments[0].size, 3);
    }
}
