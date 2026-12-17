//! What the window can do to a conversation, and search. Assembly over `nido_app`.

use std::collections::HashSet;

use nido_app::search::{Server, search as search_account};
use nido_app::text::printable;
use nido_domain::model::{AccountId, Change, Mailbox, MailboxRole, MessageHeader, ThreadSummary};
use nido_domain::ports::MessageStore;
use nido_store::Store;
use serde::{Deserialize, Serialize};

use crate::session::backend_of;
use crate::views::{Place, ThreadDto, thread_dto};

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Action {
    Read,
    Unread,
    Star,
    Unstar,
    Archive,
    Trash,
    Move {
        mailbox: String,
    },
    Pin,
    Unpin,
    /// Moves it to the spam mailbox of its account.
    Spam,
    /// Takes it out of the trash or the spam, back to the inbox.
    Restore,
    /// Puts a label of the person on it, or takes it off.
    Label {
        mailbox: String,
        on: bool,
    },
}

/// A mailbox the person made: provider-internal ones are named like their id.
fn is_label(m: &Mailbox) -> bool {
    m.role.is_none() && m.name != m.id
}

/// The messages a label has to be put on, or taken off. Gmail does not allow labels on drafts.
fn to_label<'a>(
    messages: &'a [MessageHeader],
    mailboxes: &[Mailbox],
    mailbox: &String,
    on: bool,
) -> Result<Vec<&'a MessageHeader>, String> {
    if !mailboxes.iter().any(|m| m.id == *mailbox && is_label(m)) {
        return Err("etiqueta desconocida".into());
    }
    if on && messages.iter().all(|h| h.flags.draft) {
        return Err("los borradores no admiten etiquetas".into());
    }
    Ok(messages
        .iter()
        .filter(|h| h.mailboxes.contains(mailbox) != on && !(on && h.flags.draft))
        .collect())
}

/// The change that takes a message to another mailbox: it leaves the inbox and, when acting from
/// the trash or the spam, those too (a message that keeps the mark stays hidden).
fn relocation(
    mailboxes: &[Mailbox],
    action: &Action,
    place: Option<Place>,
) -> Result<Change, String> {
    let of = |role| mailboxes.iter().find(|m| m.role == Some(role));
    let target = match action {
        Action::Move { mailbox } => mailboxes
            .iter()
            .find(|m| m.id == *mailbox)
            .ok_or("buzón desconocido")?,
        Action::Spam => of(MailboxRole::Junk).ok_or("esta cuenta no tiene carpeta de spam")?,
        _ => of(MailboxRole::Inbox).ok_or("esta cuenta no tiene bandeja de entrada")?,
    };
    let leaves = [Some(MailboxRole::Inbox), place.map(Place::role)];
    Ok(Change {
        add: vec![target.id.clone()],
        remove: leaves
            .into_iter()
            .flatten()
            .filter_map(of)
            .filter(|m| m.id != target.id)
            .map(|m| m.id.clone())
            .collect(),
        ..Change::default()
    })
}

/// Applies `action` to a conversation. Returns `false` if it was done on the server but the local
/// copy will only show it after the next sync. From the trash or the spam (`place`) it only touches
/// the messages that are there.
pub async fn act(
    store: &Store,
    account: String,
    thread: &str,
    action: Action,
    place: Option<Place>,
) -> Result<bool, String> {
    let id = AccountId(account);
    if let Action::Pin | Action::Unpin = action {
        store
            .set_pinned(&id, thread, matches!(action, Action::Pin))
            .map_err(|e| e.to_string())?;
        return Ok(true);
    }
    let backend = backend_of(store, &id.0)?;
    let messages = store
        .thread(&id, thread, place.map(Place::role))
        .map_err(|e| e.to_string())?;
    let Some(latest) = messages.last() else {
        return Err("la conversación no está en este equipo; sincroniza primero".into());
    };
    let mailboxes = store.mailboxes(&id).map_err(|e| e.to_string())?;
    let inbox = mailboxes
        .iter()
        .find(|m| m.role == Some(MailboxRole::Inbox))
        .map(|m| m.id.clone());
    let all = |keep: fn(&MessageHeader) -> bool| messages.iter().filter(|h| keep(h)).collect();
    let (targets, change): (Vec<&MessageHeader>, Option<Change>) = match &action {
        Action::Read => (
            all(|h| !h.flags.seen),
            Some(Change {
                seen: Some(true),
                ..Change::default()
            }),
        ),
        Action::Unread => (
            vec![latest],
            Some(Change {
                seen: Some(false),
                ..Change::default()
            }),
        ),
        Action::Star => (
            vec![latest],
            Some(Change {
                flagged: Some(true),
                ..Change::default()
            }),
        ),
        Action::Unstar => (
            all(|h| h.flags.flagged),
            Some(Change {
                flagged: Some(false),
                ..Change::default()
            }),
        ),
        Action::Archive => (
            all(|_| true),
            Some(Change {
                remove: inbox.into_iter().collect(),
                ..Change::default()
            }),
        ),
        Action::Move { .. } | Action::Spam | Action::Restore => {
            (all(|_| true), Some(relocation(&mailboxes, &action, place)?))
        }
        Action::Label { mailbox, on } => {
            let ids = vec![mailbox.clone()];
            let (add, remove) = if *on { (ids, vec![]) } else { (vec![], ids) };
            (
                to_label(&messages, &mailboxes, mailbox, *on)?,
                Some(Change {
                    add,
                    remove,
                    ..Change::default()
                }),
            )
        }
        Action::Trash => (all(|_| true), None),
        Action::Pin | Action::Unpin => unreachable!("handled above"),
    };
    let mut synced = true;
    for (done, header) in targets.iter().enumerate() {
        let result = match &change {
            Some(change) => nido_app::actions::modify(&backend, store, &header.key, change).await,
            None => nido_app::actions::trash(&backend, store, &header.key).await,
        };
        match result {
            Ok(local) => synced &= local,
            Err(e) if done == 0 => return Err(e.to_string()),
            Err(e) => {
                return Err(format!(
                    "solo se aplicó a {done} de {} mensajes: {e}",
                    targets.len()
                ));
            }
        }
    }
    Ok(synced)
}

#[derive(Serialize)]
pub struct MailboxDto {
    id: String,
    name: String,
}

/// Where a conversation can be moved: the inbox and the person's own mailboxes.
pub fn move_targets(store: &Store, account: String) -> Result<Vec<MailboxDto>, String> {
    let mailboxes = store
        .mailboxes(&AccountId(account))
        .map_err(|e| e.to_string())?;
    Ok(mailboxes
        .into_iter()
        .filter_map(|m| match m.role {
            Some(MailboxRole::Inbox) => Some(MailboxDto {
                id: m.id,
                name: "Bandeja de entrada".into(),
            }),
            // Provider-internal mailboxes are named like their id.
            None if m.name != m.id => Some(MailboxDto {
                name: printable(&m.name),
                id: m.id,
            }),
            _ => None,
        })
        .collect())
}

#[derive(Serialize)]
pub struct LabelDto {
    id: String,
    name: String,
    /// How many of the conversations asked about carry it, in any of their messages.
    threads: usize,
}

/// The person's labels and how many of the conversations `ids` carry each one.
pub fn thread_labels(
    store: &impl MessageStore,
    account: String,
    ids: &[String],
    place: Option<Place>,
) -> Result<Vec<LabelDto>, String> {
    let account = AccountId(account);
    let threads = ids
        .iter()
        .map(|id| store.thread(&account, id, place.map(Place::role)))
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(store
        .mailboxes(&account)
        .map_err(|e| e.to_string())?
        .into_iter()
        .filter(is_label)
        .map(|m| LabelDto {
            name: printable(&m.name),
            threads: threads
                .iter()
                .filter(|t| t.iter().any(|h| h.mailboxes.contains(&m.id)))
                .count(),
            id: m.id,
        })
        .collect())
}

#[derive(Serialize)]
pub struct SearchDto {
    threads: Vec<ThreadDto>,
    /// Why the server could not be asked, if it could not.
    notice: Option<String>,
}

const LIMIT: usize = 50;

/// Searches every account: only the local copy, or also the server if `remote`.
pub async fn search(store: &Store, query: &str, remote: bool) -> Result<SearchDto, String> {
    let mut headers = Vec::new();
    let mut notice = None;
    for account in store.accounts().map_err(|e| e.to_string())? {
        if !remote {
            headers.extend(
                store
                    .search(&account.id, query, LIMIT)
                    .map_err(|e| e.to_string())?,
            );
            continue;
        }
        let backend = match backend_of(store, &account.id.0) {
            Ok(backend) => backend,
            // One account that cannot connect must not hide the others' results.
            Err(e) => {
                headers.extend(
                    store
                        .search(&account.id, query, LIMIT)
                        .map_err(|e| e.to_string())?,
                );
                notice = Some(e);
                continue;
            }
        };
        let found = search_account(&backend, store, &account.id, query, LIMIT, Server::Always)
            .await
            .map_err(|e| e.to_string())?;
        headers.extend(found.headers);
        if let Some(e) = found.server_error {
            notice = Some(e.to_string());
        }
    }
    Ok(SearchDto {
        threads: conversations(headers).iter().map(thread_dto).collect(),
        notice,
    })
}

/// One row per conversation, with its newest matching message.
fn conversations(mut headers: Vec<MessageHeader>) -> Vec<ThreadSummary> {
    headers.sort_by_key(|h| std::cmp::Reverse(h.date));
    let mut seen = HashSet::new();
    headers
        .into_iter()
        .filter_map(|h| {
            let id = h.thread_id.clone().unwrap_or_else(|| h.key.id.clone());
            seen.insert((h.key.account.clone(), id.clone()))
                .then(|| ThreadSummary {
                    id,
                    messages: 1,
                    unread: usize::from(!h.flags.seen),
                    participants: vec![],
                    latest: h,
                })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use nido_domain::model::{Flags, MessageKey};

    fn header(account: &str, id: &str, thread: &str, date: i64) -> MessageHeader {
        MessageHeader {
            key: MessageKey {
                account: AccountId(account.into()),
                id: id.into(),
            },
            mailboxes: vec![],
            message_id: None,
            references: vec![],
            subject: None,
            from: None,
            to: vec![],
            cc: vec![],
            date: Some(date),
            flags: Flags::default(),
            thread_id: Some(thread.into()),
            snippet: None,
            size: None,
        }
    }

    #[test]
    fn leaving_the_trash_or_the_spam_removes_their_mark() {
        let boxes = [
            ("INBOX", Some(MailboxRole::Inbox)),
            ("TRASH", Some(MailboxRole::Trash)),
            ("SPAM", Some(MailboxRole::Junk)),
            ("Label_1", None),
        ]
        .map(|(id, role)| Mailbox {
            id: id.into(),
            name: id.into(),
            role,
        });
        let go = |action: Action, place| {
            let c = relocation(&boxes, &action, place).unwrap();
            (c.add.join(","), c.remove.join(","))
        };
        let to = |id: &str| Action::Move { mailbox: id.into() };
        let pair = |a: &str, b: &str| (a.to_owned(), b.to_owned());
        assert_eq!(
            go(Action::Restore, Some(Place::Trash)),
            pair("INBOX", "TRASH")
        );
        assert_eq!(
            go(Action::Restore, Some(Place::Spam)),
            pair("INBOX", "SPAM")
        );
        // From the archive: nothing to leave.
        assert_eq!(go(Action::Restore, None), pair("INBOX", ""));
        assert_eq!(
            go(to("Label_1"), Some(Place::Trash)),
            pair("Label_1", "INBOX,TRASH")
        );
        assert_eq!(go(to("Label_1"), None), pair("Label_1", "INBOX"));
        assert_eq!(go(Action::Spam, None), pair("SPAM", "INBOX"));
        assert!(relocation(&boxes, &to("nope"), None).is_err());
    }

    #[test]
    fn a_label_goes_only_where_it_is_missing_and_never_on_a_draft() {
        let boxes = [("Label_1", "Atlas"), ("UNREAD", "UNREAD")].map(|(id, name)| Mailbox {
            id: id.into(),
            name: name.into(),
            role: None,
        });
        let mut messages = ["with", "without", "draft"].map(|id| header("a", id, "t", 1));
        messages[0].mailboxes = vec!["Label_1".into()];
        messages[2].flags.draft = true;
        let go = |messages: &[MessageHeader], label: &str, on| {
            to_label(messages, &boxes, &label.to_owned(), on)
                .map(|hs| hs.iter().map(|h| h.key.id.clone()).collect::<Vec<_>>())
        };
        assert_eq!(go(&messages, "Label_1", true).unwrap(), ["without"]);
        assert_eq!(go(&messages, "Label_1", false).unwrap(), ["with"]);
        assert!(go(&messages[2..], "Label_1", true).is_err());
        // Internal or unknown mailboxes are not labels.
        assert!(go(&messages, "UNREAD", true).is_err());
        assert!(go(&messages, "nope", true).is_err());
    }

    #[test]
    fn results_are_one_row_per_conversation_and_account_newest_first() {
        let rows = conversations(vec![
            header("a", "old", "t1", 1),
            header("b", "other", "t1", 2),
            header("a", "new", "t1", 3),
        ]);
        let ids: Vec<_> = rows.iter().map(|t| t.latest.key.id.as_str()).collect();
        assert_eq!(ids, ["new", "other"]);
    }
}
