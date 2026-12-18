//! What the window shows: DTOs for the views and the conversation list. Thin conversion only; text
//! that comes from outside (senders, subjects, snippets) is cleaned here, once, before it leaves Rust.

use nido_app::compose::{reply_all, reply_to};
use nido_app::text::{body_text, has_own_colors, printable, sanitize_html};
use nido_domain::model::{
    AccountId, Address, Mailbox, MailboxRole, MessageHeader, Scope, SmartMailbox, SortBy,
    StoredMessage, ThreadSummary,
};
use nido_domain::ports::{MessageStore, Preferences};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};

/// Conversations per page (the store caps it too).
pub const PAGE: usize = 50;

/// The views of the sidebar, in order: id used by the window, label, and what they list.
const VIEWS: [(&str, &str, Scope); 8] = [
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
    (
        "spam",
        "Spam",
        Scope::Smart(SmartMailbox::Role(MailboxRole::Junk)),
    ),
];

/// The two mailboxes whose messages every other view leaves out. The window says when it is in one
/// of them, because a conversation may also have messages elsewhere.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Place {
    Trash,
    Spam,
}

impl Place {
    pub fn of(role: Option<MailboxRole>) -> Option<Self> {
        match role {
            Some(MailboxRole::Trash) => Some(Self::Trash),
            Some(MailboxRole::Junk) => Some(Self::Spam),
            _ => None,
        }
    }

    pub fn role(self) -> MailboxRole {
        match self {
            Self::Trash => MailboxRole::Trash,
            Self::Spam => MailboxRole::Junk,
        }
    }
}

#[derive(Serialize)]
pub struct ViewDto {
    pub id: &'static str,
    pub name: &'static str,
    pub unread: usize,
    pub place: Option<Place>,
    /// Its place in the default order.
    pub rank: usize,
}

pub fn place_of(scope: &Scope) -> Option<Place> {
    match scope {
        Scope::Smart(SmartMailbox::Role(role)) => Place::of(Some(*role)),
        _ => None,
    }
}

/// Every view once: first those in `ids`, in that order, and then the rest in the default one, so
/// no id from the window or the database can add a view or lose it. With its default position.
pub fn ordered<'a>(
    ids: impl IntoIterator<Item = &'a str>,
) -> Vec<(usize, &'static (&'static str, &'static str, Scope))> {
    let ids: Vec<&str> = ids.into_iter().collect();
    let mut views: Vec<_> = VIEWS.iter().enumerate().collect();
    views.sort_by_key(|(_, (id, ..))| ids.iter().position(|i| i == id).unwrap_or(usize::MAX));
    views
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

/// A mailbox of one account, listed under it in the sidebar.
#[derive(Serialize)]
pub struct BoxDto {
    /// View id (`mb:<account>/<mailbox>`), the same the window sends to `threads`.
    pub id: String,
    pub name: String,
    pub unread: usize,
    pub place: Option<Place>,
}

#[derive(Serialize)]
pub struct AccountBoxes {
    pub email: String,
    pub boxes: Vec<BoxDto>,
}

const BOX_PREFIX: &str = "mb:";

fn box_id(account: &AccountId, mailbox: &str) -> String {
    format!("{BOX_PREFIX}{}/{mailbox}", account.0)
}

/// Splits `mb:<account>/<mailbox>`. Account ids have no `/`, mailbox ids may.
fn split_box_id(id: &str) -> Option<(&str, &str)> {
    id.strip_prefix(BOX_PREFIX)?.split_once('/')
}

/// Name and sidebar position of a role; `All` ("all mail") is not shown, the unified views cover it.
fn role_slot(role: MailboxRole) -> Option<(usize, &'static str)> {
    Some(match role {
        MailboxRole::Inbox => (0, "Bandeja de entrada"),
        MailboxRole::Drafts => (1, "Borradores"),
        MailboxRole::Sent => (2, "Enviados"),
        MailboxRole::Archive => (3, "Archivados"),
        MailboxRole::Junk => (4, "Spam"),
        MailboxRole::Trash => (5, "Papelera"),
        MailboxRole::All => return None,
    })
}

/// The mailboxes of every account: the standard ones in a fixed order, then the person's own labels
/// (provider-internal mailboxes are named like their id and stay out).
pub fn account_boxes(store: &impl MessageStore) -> Result<Vec<AccountBoxes>, String> {
    let err = |e: nido_domain::error::Error| e.to_string();
    store
        .accounts()
        .map_err(err)?
        .into_iter()
        .map(|account| {
            let unread: HashMap<String, usize> = store
                .unread_counts(&account.id)
                .map_err(err)?
                .into_iter()
                .collect();
            let mut boxes: Vec<(usize, BoxDto)> = store
                .mailboxes(&account.id)
                .map_err(err)?
                .into_iter()
                .filter_map(|m| {
                    let (rank, name) = match m.role {
                        Some(role) => {
                            let (rank, name) = role_slot(role)?;
                            (rank, name.to_owned())
                        }
                        None if m.name != m.id => (usize::MAX, printable(&m.name)),
                        None => return None,
                    };
                    Some((
                        rank,
                        BoxDto {
                            id: box_id(&account.id, &m.id),
                            unread: unread.get(&m.id).copied().unwrap_or(0),
                            name,
                            place: Place::of(m.role),
                        },
                    ))
                })
                .collect();
            boxes.sort_by_key(|(rank, _)| *rank); // stable: labels keep the store's name order
            Ok(AccountBoxes {
                email: printable(&account.email),
                boxes: boxes.into_iter().map(|(_, b)| b).collect(),
            })
        })
        .collect()
}

/// The scope of a view id from the window: one of ours, or a mailbox that exists in the store.
pub fn view_scope(store: &impl MessageStore, id: &str) -> Result<Scope, String> {
    if let Some(scope) = scope_of(id) {
        return Ok(scope.clone());
    }
    let unknown = || "vista desconocida".to_owned();
    let (account, mailbox) = split_box_id(id).ok_or_else(unknown)?;
    let account = AccountId(account.to_owned());
    let known = store
        .mailboxes(&account)
        .map_err(|e| e.to_string())?
        .iter()
        .any(|m| m.id == mailbox);
    if !known {
        return Err(unknown());
    }
    Ok(Scope::Mailbox {
        account,
        mailbox: mailbox.to_owned(),
    })
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum SortKey {
    #[default]
    Date,
    Size,
    Subject,
}

impl From<SortKey> for SortBy {
    fn from(key: SortKey) -> Self {
        match key {
            SortKey::Date => Self::Date,
            SortKey::Size => Self::Size,
            SortKey::Subject => Self::Subject,
        }
    }
}

/// How a view is sorted.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, Default, PartialEq)]
pub struct Sort {
    pub by: SortKey,
    pub reversed: bool,
}

/// The sort of each view that does not have the default one, by view id. Kept in the encrypted
/// database and not in the window: the ids of mailbox views have the address of the account.
const SORTS: &str = "list.sorts";

fn sorts(store: &impl Preferences) -> Result<BTreeMap<String, Sort>, String> {
    let saved = store.preference(SORTS).map_err(|e| e.to_string())?;
    Ok(saved
        .and_then(|json| serde_json::from_str(&json).ok())
        .unwrap_or_default())
}

pub fn sort_of(store: &impl Preferences, view: &str) -> Result<Sort, String> {
    Ok(sorts(store)?.get(view).copied().unwrap_or_default())
}

pub fn set_sort(
    store: &(impl MessageStore + Preferences),
    view: String,
    sort: Sort,
) -> Result<(), String> {
    view_scope(store, &view)?;
    let mut all = sorts(store)?;
    all.insert(view, sort);
    save_sorts(store, all)
}

/// Forgets the sort of the views that no longer exist.
pub fn prune_sorts(store: &(impl MessageStore + Preferences)) -> Result<(), String> {
    save_sorts(store, sorts(store)?)
}

fn save_sorts(
    store: &(impl MessageStore + Preferences),
    mut all: BTreeMap<String, Sort>,
) -> Result<(), String> {
    all.retain(|view, sort| *sort != Sort::default() && view_scope(store, view).is_ok());
    let json = serde_json::to_string(&all).map_err(|e| e.to_string())?;
    store
        .set_preference(SORTS, &json)
        .map_err(|e| e.to_string())
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Filed {
    Inbox,
    Archive,
}

/// Whether a conversation can be archived (something is in the inbox) or brought back (something is
/// archived, as in the archive view). Neither if there is only sent mail or drafts.
fn filed(messages: &[MessageHeader], mailboxes: &[Mailbox]) -> Option<Filed> {
    let is = |h: &MessageHeader, roles: &[MailboxRole]| {
        mailboxes
            .iter()
            .any(|m| m.role.is_some_and(|r| roles.contains(&r)) && h.mailboxes.contains(&m.id))
    };
    let system = [
        MailboxRole::Inbox,
        MailboxRole::Sent,
        MailboxRole::Drafts,
        MailboxRole::Trash,
        MailboxRole::Junk,
    ];
    if messages.iter().any(|h| is(h, &[MailboxRole::Inbox])) {
        Some(Filed::Inbox)
    } else if messages.iter().any(|h| !h.flags.draft && !is(h, &system)) {
        Some(Filed::Archive)
    } else {
        None
    }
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
    /// Address of the other side: the first participant who is not the account itself.
    pub address: String,
    pub subject: String,
    pub snippet: String,
    /// Unix seconds of the latest message.
    pub date: Option<i64>,
    pub messages: usize,
    pub unread: usize,
    pub starred: bool,
    pub filed: Option<Filed>,
    /// The latest message has more people to answer than its sender.
    pub reply_all: bool,
}

#[derive(Serialize)]
pub struct ThreadsPage {
    pub pinned: Vec<ThreadDto>,
    pub threads: Vec<ThreadDto>,
    /// Messages in the whole view that pass the filters, not in the page.
    pub total: usize,
    pub sort: Sort,
    /// `true` if there may be more after this page.
    pub more: bool,
}

// Account ids are `provider:address`.
fn own_address(account: &AccountId) -> &str {
    account.0.split_once(':').map_or("", |(_, address)| address)
}

/// Bare addresses for the fields of the form: a display name could have commas.
#[derive(Serialize, Debug, PartialEq)]
pub struct Recipients {
    pub to: String,
    pub cc: String,
}

fn bare(all: &[Address]) -> String {
    let emails: Vec<_> = all.iter().map(|a| printable(&a.email)).collect();
    emails.join(", ")
}

/// Who a reply to everyone goes to; `None` if it is the same as a plain reply, or a draft.
fn everyone(h: &MessageHeader) -> Option<Recipients> {
    if h.flags.draft {
        return None;
    }
    let (to, cc) = reply_all(h, own_address(&h.key.account))?;
    Some(Recipients {
        to: bare(&to),
        cc: bare(&cc),
    })
}

/// The rows of a list. `filed` looks at the whole conversation: a row may know only one message.
pub fn thread_dtos(
    store: &impl MessageStore,
    threads: &[ThreadSummary],
) -> Result<Vec<ThreadDto>, String> {
    let mut boxes: HashMap<&AccountId, Vec<Mailbox>> = HashMap::new();
    threads
        .iter()
        .map(|t| {
            let account = &t.latest.key.account;
            if !boxes.contains_key(account) {
                boxes.insert(
                    account,
                    store.mailboxes(account).map_err(|e| e.to_string())?,
                );
            }
            let mut messages = store
                .thread(account, &t.id, None)
                .map_err(|e| e.to_string())?;
            if messages.is_empty() {
                // A result of the server that is not in the local copy.
                messages.push(t.latest.clone());
            }
            Ok(ThreadDto {
                filed: filed(&messages, &boxes[account]),
                ..thread_dto(t)
            })
        })
        .collect()
}

fn thread_dto(t: &ThreadSummary) -> ThreadDto {
    let from = t.latest.from.as_ref().map_or(String::new(), |a| {
        printable(
            a.name
                .as_deref()
                .filter(|n| !n.trim().is_empty())
                .unwrap_or(&a.email),
        )
    });
    let own = own_address(&t.latest.key.account);
    let address = t
        .participants
        .iter()
        .find(|a| !a.email.eq_ignore_ascii_case(own))
        .or(t.latest.from.as_ref())
        .map_or(String::new(), |a| printable(&a.email));
    ThreadDto {
        account: t.latest.key.account.0.clone(),
        id: t.id.clone(),
        message: t.latest.key.id.clone(),
        from,
        address,
        subject: printable(t.latest.subject.as_deref().unwrap_or("(sin asunto)")),
        snippet: printable(t.latest.snippet.as_deref().unwrap_or("")),
        date: t.latest.date,
        messages: t.messages,
        unread: t.unread,
        starred: t.latest.flags.flagged,
        filed: None,
        reply_all: everyone(&t.latest).is_some(),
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
    /// Bare addresses a plain reply goes to.
    pub reply_to: String,
    pub reply_all: Option<Recipients>,
    pub date: Option<i64>,
    pub subject: String,
    pub snippet: String,
    pub unread: bool,
    pub draft: bool,
    /// View ids (`mb:…`, as in `BoxDto`) of the mailboxes it is in; the window knows their names.
    pub mailboxes: Vec<String>,
    pub text: Option<String>,
    /// Already sanitised (`sanitize_html`): safe to show inside a sandboxed frame.
    pub html: Option<String>,
    /// The HTML sets colours, so it is shown on a light page whatever the theme.
    pub own_colors: bool,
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
    let html = raw.map(|html| sanitize_html(html, images));
    MessageDto {
        id: h.key.id.clone(),
        from: h.from.as_ref().map(who).unwrap_or_default(),
        to: h.to.iter().map(who).collect(),
        reply_to: bare(&reply_to(h, own_address(&h.key.account))),
        reply_all: everyone(h),
        date: h.date,
        subject: printable(h.subject.as_deref().unwrap_or("(sin asunto)")),
        snippet: printable(h.snippet.as_deref().unwrap_or("")),
        unread: !h.flags.seen,
        draft: h.flags.draft,
        mailboxes: h
            .mailboxes
            .iter()
            .map(|m| box_id(&h.key.account, m))
            .collect(),
        text: body.and_then(|b| b.body.text.as_deref()).map(body_text),
        own_colors: html.as_deref().is_some_and(has_own_colors),
        html,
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
    fn archiving_is_for_the_inbox_and_bringing_back_for_the_archived() {
        let boxes = [
            ("INBOX", Some(MailboxRole::Inbox)),
            ("SENT", Some(MailboxRole::Sent)),
            ("Label_1", None),
        ]
        .map(|(id, role)| Mailbox {
            id: id.into(),
            name: id.into(),
            role,
        });
        let go = |messages: &[&[&str]]| {
            let headers: Vec<_> = messages
                .iter()
                .map(|ids| {
                    let mut h = summary(None, None).latest;
                    h.mailboxes = ids.iter().map(|id| id.to_string()).collect();
                    h
                })
                .collect();
            filed(&headers, &boxes)
        };
        assert_eq!(go(&[&["Label_1"], &["INBOX"]]), Some(Filed::Inbox));
        // With a label, or answered: archived all the same.
        assert_eq!(go(&[&["Label_1"], &["SENT"]]), Some(Filed::Archive));
        assert_eq!(go(&[&[]]), Some(Filed::Archive));
        assert_eq!(go(&[&["SENT"]]), None);
        let mut draft = summary(None, None).latest;
        draft.flags.draft = true;
        assert_eq!(filed(&[draft], &boxes), None);
    }

    #[test]
    fn the_address_is_the_first_participant_who_is_not_the_account() {
        let who = |email: &str| Address {
            name: None,
            email: email.into(),
        };
        let mut t = summary(Some(who("me@x.com")), None);
        t.latest.key.account = AccountId("gmail:me@x.com".into());
        // Only me: a note to myself.
        assert_eq!(thread_dto(&t).address, "me@x.com");
        t.participants = vec![who("Me@x.com"), who("ana@x.com"), who("b@x.com")];
        assert_eq!(thread_dto(&t).address, "ana@x.com");
    }

    #[test]
    fn a_reply_to_all_is_offered_with_bare_addresses_and_never_on_a_draft() {
        let who = |name: &str, email: &str| Address {
            name: Some(name.into()),
            email: email.into(),
        };
        let mut t = summary(Some(who("Ana", "ana@x.com")), None);
        t.latest.key.account = AccountId("gmail:me@x.com".into());
        t.latest.to = vec![who("Yo", "me@x.com"), who("Gil, Eva", "eva@x.com")];
        let dto = message_dto(&t.latest, None, false);
        assert_eq!(dto.reply_to, "ana@x.com");
        let all = dto.reply_all.unwrap();
        assert_eq!((&*all.to, &*all.cc), ("ana@x.com", "eva@x.com"));
        assert!(thread_dto(&t).reply_all);
        t.latest.flags.draft = true;
        assert!(!thread_dto(&t).reply_all);
    }

    #[test]
    fn the_sort_of_a_view_is_kept_until_its_account_goes() {
        use nido_domain::model::{Account, Mailbox, Secret};
        let store =
            nido_store::Store::open(":memory:".as_ref(), &Secret::new("0".repeat(64))).unwrap();
        let id = AccountId("gmail:a@x.com".into());
        store
            .save_account(&Account {
                id: id.clone(),
                email: "a@x.com".into(),
                provider: "gmail".into(),
            })
            .unwrap();
        let label = Mailbox {
            id: "L1".into(),
            name: "Atlas".into(),
            role: None,
        };
        store.save_mailboxes(&id, &[label]).unwrap();
        let by_size = Sort {
            by: SortKey::Size,
            reversed: true,
        };
        let view = "mb:gmail:a@x.com/L1";
        set_sort(&store, view.into(), by_size).unwrap();
        set_sort(&store, "sent".into(), by_size).unwrap();
        assert_eq!(sort_of(&store, view).unwrap(), by_size);
        assert_eq!(sort_of(&store, "inbox").unwrap(), Sort::default());
        assert!(set_sort(&store, "nope".into(), by_size).is_err());

        store.remove_account(&id).unwrap();
        prune_sorts(&store).unwrap();
        let kept = store.preference(SORTS).unwrap().unwrap();
        assert_eq!(kept, r#"{"sent":{"by":"size","reversed":true}}"#);
        // Back to the default one: nothing to keep.
        set_sort(&store, "sent".into(), Sort::default()).unwrap();
        assert_eq!(store.preference(SORTS).unwrap().unwrap(), "{}");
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
    fn a_saved_order_never_adds_or_loses_a_view() {
        let order = |ids: &[&str]| -> Vec<&str> {
            let views = ordered(ids.iter().copied());
            views.iter().map(|(_, (id, ..))| *id).collect()
        };
        let default = order(&[""]);
        assert_eq!(default[..2], ["inbox", "unread"]);
        let mine = order(&["spam", "../x", "sent", "spam"]);
        assert_eq!(mine[..4], ["spam", "sent", "inbox", "unread"]);
        assert_eq!(mine.len(), default.len());
        assert_eq!(ordered(["spam"])[0].0, default.len() - 1);
    }

    #[test]
    fn mailbox_view_ids_split_on_the_first_slash() {
        assert_eq!(
            split_box_id("mb:gmail:a@b.c/Label_1/x"),
            Some(("gmail:a@b.c", "Label_1/x"))
        );
        assert_eq!(split_box_id("mb:nope"), None);
        assert_eq!(split_box_id("inbox"), None);
        assert!(scope_of("mb:gmail:a@b.c/INBOX").is_none());
    }

    #[test]
    fn a_message_without_a_kept_body_still_shows_its_header() {
        let mut t = summary(None, Some("Hola"));
        t.latest.mailboxes = vec!["INBOX".into()];
        let dto = message_dto(&t.latest, None, false);
        assert_eq!(dto.subject, "Hola");
        assert_eq!(dto.mailboxes, ["mb:a/INBOX"]);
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
