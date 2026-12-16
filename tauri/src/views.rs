//! What the window shows: DTOs for the views and the conversation list. Thin conversion only; text
//! that comes from outside (senders, subjects, snippets) is cleaned here, once, before it leaves Rust.

use nido_app::text::printable;
use nido_domain::model::{MailboxRole, Scope, SmartMailbox, ThreadSummary};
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
        from,
        subject: printable(t.latest.subject.as_deref().unwrap_or("(sin asunto)")),
        snippet: printable(t.latest.snippet.as_deref().unwrap_or("")),
        date: t.latest.date,
        messages: t.messages,
        unread: t.unread,
        starred: t.latest.flags.flagged,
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
        assert!(scope_of("inbox").is_some());
        assert!(scope_of("trash").is_some());
        assert!(scope_of("../x").is_none());
        assert!(scope_of("").is_none());
    }
}
