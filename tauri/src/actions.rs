//! What the window can do to a conversation, and search. Assembly over `nido_app`.

use std::collections::HashSet;

use nido_app::search::{Server, search as search_account};
use nido_app::text::printable;
use nido_domain::error::Error;
use nido_domain::model::{AccountId, Change, Mailbox, MailboxRole, MessageHeader, ThreadSummary};
use nido_domain::ports::{FlaggedThreads, MailLabels, MessageStore, Mutes};
use nido_store::Store;
use serde::{Deserialize, Serialize};

use crate::failure::Failure;
use crate::session::{backend_of, label_colors};
use crate::views::{Place, ThreadDto, split_box_id, thread_dtos};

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
    Flag,
    Unflag,
    /// Archives it, and whatever arrives in it from now on.
    Mute,
    /// What arrives stays in the inbox again. Nothing comes back by itself.
    Unmute,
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
pub fn is_label(m: &Mailbox) -> bool {
    m.role.is_none() && m.name != m.id
}

/// The messages a label has to be put on, or taken off. Gmail does not allow labels on drafts.
fn to_label<'a>(
    messages: &'a [MessageHeader],
    mailboxes: &[Mailbox],
    mailbox: &String,
    on: bool,
) -> Result<Vec<&'a MessageHeader>, Failure> {
    if !mailboxes.iter().any(|m| m.id == *mailbox && is_label(m)) {
        return Err("unknownLabel".into());
    }
    if on && messages.iter().all(|h| h.flags.draft) {
        return Err("draftsTakeNoLabels".into());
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
) -> Result<Change, Failure> {
    let of = |role| mailboxes.iter().find(|m| m.role == Some(role));
    let target = match action {
        Action::Move { mailbox } => mailboxes
            .iter()
            .find(|m| m.id == *mailbox)
            .ok_or("unknownMailbox")?,
        Action::Spam => of(MailboxRole::Junk).ok_or("noSpamFolder")?,
        _ => of(MailboxRole::Inbox).ok_or("noInbox")?,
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
) -> Result<bool, Failure> {
    let id = AccountId(account);
    if let Action::Pin | Action::Unpin = action {
        store.set_pinned(&id, thread, matches!(action, Action::Pin))?;
        return Ok(true);
    }
    if let Action::Flag | Action::Unflag = action {
        store.set_thread_flag(&id, thread, matches!(action, Action::Flag))?;
        return Ok(true);
    }
    if let Action::Unmute = action {
        store.set_muted(&id, thread, false)?;
        return Ok(true);
    }
    let backend = backend_of(store, &id.0)?;
    let messages = store.thread(&id, thread, place.map(Place::role))?;
    let Some(latest) = messages.last() else {
        return Err("notOnThisComputer".into());
    };
    let mailboxes = store.mailboxes(&id)?;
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
        Action::Mute => (
            messages
                .iter()
                .filter(|h| inbox.as_ref().is_some_and(|i| h.mailboxes.contains(i)))
                .collect(),
            Some(Change {
                remove: inbox.iter().cloned().collect(),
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
        Action::Pin | Action::Unpin | Action::Flag | Action::Unflag | Action::Unmute => {
            unreachable!("handled above")
        }
    };
    let mut synced = true;
    for (done, header) in targets.iter().enumerate() {
        let result = match &change {
            Some(change) => nido_app::actions::modify(&backend, store, &header.key, change).await,
            None => nido_app::actions::trash(&backend, store, &header.key).await,
        };
        match result {
            Ok(local) => synced &= local,
            Err(e) if done == 0 => return Err(e.into()),
            Err(e) => {
                let count = format!("{done}/{}", targets.len());
                return Err(Failure::with("partlyDone", count).because(e));
            }
        }
    }
    if let Action::Mute = action {
        store.set_muted(&id, thread, true)?;
    }
    Ok(synced)
}

#[derive(Serialize)]
pub struct MailboxDto {
    id: String,
    /// As in `BoxDto`.
    role: Option<&'static str>,
    name: String,
}

/// Where a conversation can be moved: the inbox and the person's own mailboxes.
pub fn move_targets(store: &Store, account: String) -> Result<Vec<MailboxDto>, Failure> {
    let mailboxes = store.mailboxes(&AccountId(account))?;
    Ok(mailboxes
        .into_iter()
        .filter_map(|m| match m.role {
            Some(MailboxRole::Inbox) => Some(MailboxDto {
                id: m.id,
                role: Some("inbox"),
                name: String::new(),
            }),
            // Provider-internal mailboxes are named like their id.
            None if m.name != m.id => Some(MailboxDto {
                role: None,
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
    color: Option<String>,
    /// How many of the conversations asked about carry it, in any of their messages.
    threads: usize,
}

#[derive(Serialize)]
pub struct ThreadLabels {
    labels: Vec<LabelDto>,
    /// More of them can be made.
    create: bool,
}

/// The mailbox called `name`: two cannot differ only in case.
fn named<'a>(all: &'a [Mailbox], name: &str) -> Option<&'a Mailbox> {
    all.iter()
        .find(|m| m.name.to_lowercase() == name.to_lowercase())
}

/// The account and the label of the view `view` (`mb:<account>/<mailbox>`), if it is one.
fn label_of<'a>(store: &impl MessageStore, view: &'a str) -> Result<(AccountId, &'a str), Failure> {
    let (account, label) = split_box_id(view).ok_or("unknownLabel")?;
    let id = AccountId(account.into());
    if !store
        .mailboxes(&id)?
        .iter()
        .any(|m| m.id == label && is_label(m))
    {
        return Err("unknownLabel".into());
    }
    Ok((id, label))
}

/// Makes a label on the server and keeps it here without waiting for the next sync. Returns its id.
pub async fn create_label(store: &Store, account: String, name: &str) -> Result<String, Failure> {
    let id = AccountId(account);
    let name = name.trim();
    if named(&store.mailboxes(&id)?, name).is_some() {
        return Err("labelExists".into());
    }
    let label = backend_of(store, &id.0)?.create_label(name).await?;
    let made = label.id.clone();
    // Read again: a sync may have brought it meanwhile.
    let mut all = store.mailboxes(&id)?;
    all.retain(|m| m.id != made);
    all.push(label);
    store.save_mailboxes(&id, &all)?;
    Ok(made)
}

/// Paints the label of the view `view` (`mb:<account>/<mailbox>`), on the server and here.
pub async fn color_label(store: &Store, view: &str, color: &str) -> Result<(), Failure> {
    let (id, label) = label_of(store, view)?;
    backend_of(store, &id.0)?
        .set_label_color(label, color)
        .await?;
    // Read again: a sync may have changed them meanwhile.
    let mut all = store.mailboxes(&id)?;
    for m in all.iter_mut().filter(|m| m.id == label) {
        m.color = Some(color.into());
    }
    Ok(store.save_mailboxes(&id, &all)?)
}

/// Gives another name to the label of a view, on the server and here.
pub async fn rename_label(store: &Store, view: &str, name: &str) -> Result<(), Failure> {
    let (id, label) = label_of(store, view)?;
    let name = name.trim();
    // Its own name may change only in case.
    if named(&store.mailboxes(&id)?, name).is_some_and(|m| m.id != label) {
        return Err("labelExists".into());
    }
    backend_of(store, &id.0)?.rename_label(label, name).await?;
    let mut all = store.mailboxes(&id)?;
    for m in all.iter_mut().filter(|m| m.id == label) {
        m.name = name.into();
    }
    Ok(store.save_mailboxes(&id, &all)?)
}

/// Deletes the label of a view, on the server and here. Its messages stay.
pub async fn delete_label(store: &Store, view: &str) -> Result<(), Failure> {
    let (id, label) = label_of(store, view)?;
    match backend_of(store, &id.0)?.delete_label(label).await {
        // Deleted elsewhere meanwhile.
        Ok(()) | Err(Error::NotFound) => {}
        Err(e) => return Err(e.into()),
    }
    let mut all = store.mailboxes(&id)?;
    all.retain(|m| m.id != label);
    Ok(store.save_mailboxes(&id, &all)?)
}

/// The person's labels and how many of the conversations `ids` carry each one.
pub fn thread_labels(
    store: &impl MessageStore,
    account: String,
    ids: &[String],
    place: Option<Place>,
) -> Result<ThreadLabels, Failure> {
    let account = AccountId(account);
    let threads = ids
        .iter()
        .map(|id| store.thread(&account, id, place.map(Place::role)))
        .collect::<Result<Vec<_>, _>>()?;
    let create = store
        .accounts()?
        .iter()
        .any(|a| a.id == account && !label_colors(a).is_empty());
    let labels = store
        .mailboxes(&account)?
        .into_iter()
        .filter(is_label)
        .map(|m| LabelDto {
            name: printable(&m.name),
            threads: threads
                .iter()
                .filter(|t| t.iter().any(|h| h.mailboxes.contains(&m.id)))
                .count(),
            id: m.id,
            color: m.color,
        })
        .collect();
    Ok(ThreadLabels { labels, create })
}

#[derive(Serialize)]
pub struct SearchDto {
    threads: Vec<ThreadDto>,
    /// Why the server could not be asked, if it could not.
    notice: Option<Failure>,
}

const LIMIT: usize = 50;

/// Searches every account: only the local copy, or also the server if `remote`.
pub async fn search(store: &Store, query: &str, remote: bool) -> Result<SearchDto, Failure> {
    let mut headers = Vec::new();
    let mut notice = None;
    for account in store.accounts()? {
        if !remote {
            headers.extend(store.search(&account.id, query, LIMIT)?);
            continue;
        }
        let backend = match backend_of(store, &account.id.0) {
            Ok(backend) => backend,
            // One account that cannot connect must not hide the others' results.
            Err(e) => {
                headers.extend(store.search(&account.id, query, LIMIT)?);
                notice = Some(e);
                continue;
            }
        };
        let found =
            search_account(&backend, store, &account.id, query, LIMIT, Server::Always).await?;
        headers.extend(found.headers);
        if let Some(e) = found.server_error {
            notice = Some(e.into());
        }
    }
    Ok(SearchDto {
        threads: thread_dtos(store, &conversations(headers))?,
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
            verified: false,
            key: MessageKey {
                account: AccountId(account.into()),
                id: id.into(),
            },
            mailboxes: vec![],
            message_id: None,
            references: vec![],
            subject: None,
            from: None,
            reply_to: None,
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
            color: None,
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
            color: None,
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
