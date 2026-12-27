//! What the window shows: DTOs for the views and the conversation list. Thin conversion only; text
//! that comes from outside (senders, subjects, snippets) is cleaned here, once, before it leaves Rust.

use nido_app::compose::{knows_reply_to, reply_all, reply_to};
use nido_app::logos::Checked;
use nido_app::senders::kind;
use nido_app::text::{body_text, has_own_colors, printable, sanitize_html};
use nido_domain::model::{
    AccountId, Address, Mailbox, MailboxRole, MessageHeader, Scope, SmartMailbox, SortBy,
    StoredMessage, ThreadSummary,
};
use nido_domain::ports::{FlaggedThreads, MessageStore, Mutes, PhotoStore, Preferences};
use serde::{Deserialize, Serialize};

use crate::actions::is_label;
use crate::failure::Failure;
use crate::photos::photo_of;
use crate::session::now;
use std::collections::{BTreeMap, HashMap};

/// Conversations per page (the store caps it too).
pub const PAGE: usize = 50;

/// The views of all the accounts, in order: id used by the window, which names them, and what they
/// list.
const VIEWS: [(&str, Scope); 13] = [
    (
        "inbox",
        Scope::Smart(SmartMailbox::Role(MailboxRole::Inbox)),
    ),
    ("unread", Scope::Smart(SmartMailbox::Unread)),
    ("starred", Scope::Smart(SmartMailbox::Starred)),
    ("flagged", Scope::Smart(SmartMailbox::Flagged)),
    ("me", Scope::Smart(SmartMailbox::ToMe)),
    ("attachments", Scope::Smart(SmartMailbox::Attachments)),
    ("today", Scope::Smart(SmartMailbox::Today)),
    ("sent", Scope::Smart(SmartMailbox::Role(MailboxRole::Sent))),
    (
        "drafts",
        Scope::Smart(SmartMailbox::Role(MailboxRole::Drafts)),
    ),
    (
        "archive",
        Scope::Smart(SmartMailbox::Role(MailboxRole::Archive)),
    ),
    ("muted", Scope::Smart(SmartMailbox::Muted)),
    (
        "trash",
        Scope::Smart(SmartMailbox::Role(MailboxRole::Trash)),
    ),
    ("spam", Scope::Smart(SmartMailbox::Role(MailboxRole::Junk))),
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
    pub id: String,
    /// The account, if it is the inbox of one; the window names the others.
    pub name: Option<String>,
    /// It gathers more than one account.
    pub together: bool,
    pub unread: usize,
    pub place: Option<Place>,
    /// Its place in the default order.
    pub rank: usize,
    /// Shown until the person chooses which ones are.
    pub usual: bool,
}

pub fn place_of(scope: &Scope) -> Option<Place> {
    match scope {
        Scope::Smart(SmartMailbox::Role(role)) => Place::of(Some(*role)),
        _ => None,
    }
}

/// A view of the top of the sidebar.
struct TopView {
    id: String,
    scope: Scope,
    name: Option<String>,
}

/// The views of the top of the sidebar, in the default order. With several accounts, the inbox of
/// each one follows the one that gathers them all.
fn top_views(store: &impl MessageStore) -> Result<Vec<TopView>, Failure> {
    let mut views: Vec<TopView> = VIEWS
        .iter()
        .map(|(id, scope)| TopView {
            id: (*id).into(),
            scope: scope.clone(),
            name: None,
        })
        .collect();
    let accounts = store.accounts()?;
    if accounts.len() > 1 {
        let mut inboxes = vec![];
        for account in accounts {
            let boxes = store.mailboxes(&account.id)?;
            let inbox = boxes
                .into_iter()
                .find(|m| m.role == Some(MailboxRole::Inbox));
            // None until its first sync.
            inboxes.extend(inbox.map(|m| TopView {
                id: box_id(&account.id, &m.id),
                name: Some(printable(&account.email)),
                scope: Scope::Mailbox {
                    account: account.id,
                    mailbox: m.id,
                },
            }));
        }
        views.splice(1..1, inboxes);
    }
    Ok(views)
}

const VIEW_ORDER: &str = "views.order";
const HIDDEN_VIEWS: &str = "views.hidden";
const ACCOUNT_ORDER: &str = "accounts.order";

/// The views shown until the person chooses.
const USUAL_VIEWS: [&str; 5] = ["inbox", "unread", "sent", "drafts", "trash"];

fn usual(id: &str) -> bool {
    USUAL_VIEWS.contains(&id)
}

/// The views with their unread counts, in the order the person chose. The ones it does not have
/// go last, in the default order.
pub fn views(store: &(impl MessageStore + Preferences)) -> Result<Vec<ViewDto>, Failure> {
    let together = store.accounts()?.len() > 1;
    let saved = store.preference(VIEW_ORDER)?.unwrap_or_default();
    let order: Vec<&str> = saved.split(',').collect();
    let mut views: Vec<_> = top_views(store)?.into_iter().enumerate().collect();
    views.sort_by_key(|(_, v)| {
        order
            .iter()
            .position(|id| *id == v.id)
            .unwrap_or(usize::MAX)
    });
    views
        .into_iter()
        .map(|(rank, v)| {
            Ok(ViewDto {
                unread: store.unread_count(&v.scope)?,
                place: place_of(&v.scope),
                together: together && v.name.is_none(),
                usual: usual(&v.id),
                id: v.id,
                name: v.name,
                rank,
            })
        })
        .collect()
}

/// The known views among `ids`, each once: what comes from the window or from the database goes
/// through here.
fn known<'a>(
    store: &impl MessageStore,
    ids: impl IntoIterator<Item = &'a str>,
) -> Result<Vec<&'a str>, Failure> {
    let views = top_views(store)?;
    let mut kept = vec![];
    for id in ids {
        if !kept.contains(&id) && views.iter().any(|v| v.id == id) {
            kept.push(id);
        }
    }
    Ok(kept)
}

pub fn set_view_order(
    store: &(impl MessageStore + Preferences),
    ids: &[String],
) -> Result<(), Failure> {
    let order = known(store, ids.iter().map(String::as_str))?.join(",");
    store
        .set_preference(VIEW_ORDER, &order)
        .map_err(Failure::from)
}

/// The views that are not in the sidebar; never the inbox. The usual ones are left until the
/// person chooses.
pub fn hidden_views(store: &(impl MessageStore + Preferences)) -> Result<Vec<String>, Failure> {
    let Some(saved) = store.preference(HIDDEN_VIEWS)? else {
        let views = top_views(store)?.into_iter().map(|v| v.id);
        return Ok(views.filter(|id| !usual(id)).collect());
    };
    let hidden = known(store, saved.split(',').filter(|id| *id != "inbox"))?;
    Ok(hidden.into_iter().map(str::to_owned).collect())
}

pub fn set_hidden_views(
    store: &(impl MessageStore + Preferences),
    ids: &[String],
) -> Result<(), Failure> {
    let ids = ids.iter().map(String::as_str).filter(|id| *id != "inbox");
    let hidden = known(store, ids)?.join(",");
    store
        .set_preference(HIDDEN_VIEWS, &hidden)
        .map_err(Failure::from)
}

/// The scope of a view id from the window; `None` if it is not one of ours.
pub fn scope_of(id: &str) -> Option<&'static Scope> {
    VIEWS
        .iter()
        .find(|(v, ..)| *v == id)
        .map(|(_, scope)| scope)
}

/// A mailbox of one account, listed under it in the sidebar.
#[derive(Serialize)]
pub struct BoxDto {
    /// View id (`mb:<account>/<mailbox>`), the same the window sends to `threads`.
    pub id: String,
    /// The view of all the accounts it is part of: the window names it alike. `None`: a label.
    pub role: Option<&'static str>,
    /// Of a label.
    pub name: String,
    /// Of a label that has one, as `#rrggbb`.
    pub color: Option<String>,
    pub unread: usize,
    pub place: Option<Place>,
}

#[derive(Serialize)]
pub struct AccountBoxes {
    pub id: String,
    pub email: String,
    pub boxes: Vec<BoxDto>,
    /// The ones its labels can have, in rows of eight hues. Empty: it has no labels, only folders.
    pub colors: &'static [&'static str],
}

const BOX_PREFIX: &str = "mb:";

fn box_id(account: &AccountId, mailbox: &str) -> String {
    format!("{BOX_PREFIX}{}/{mailbox}", account.0)
}

/// Splits `mb:<account>/<mailbox>`. Account ids have no `/`, mailbox ids may.
pub fn split_box_id(id: &str) -> Option<(&str, &str)> {
    id.strip_prefix(BOX_PREFIX)?.split_once('/')
}

/// Sidebar position and view id of a role; `All` ("all mail") is not shown, the unified views cover it.
fn role_slot(role: MailboxRole) -> Option<(usize, &'static str)> {
    Some(match role {
        MailboxRole::Inbox => (0, "inbox"),
        MailboxRole::Drafts => (1, "drafts"),
        MailboxRole::Sent => (2, "sent"),
        MailboxRole::Archive => (3, "archive"),
        MailboxRole::Junk => (4, "spam"),
        MailboxRole::Trash => (5, "trash"),
        MailboxRole::All => return None,
    })
}

/// The mailboxes of every account: the standard ones in a fixed order, then the person's own labels
/// (provider-internal mailboxes are named like their id and stay out).
///
/// The accounts go in the order the person chose, and the new ones after them.
pub fn account_boxes(
    store: &(impl MessageStore + Preferences),
) -> Result<Vec<AccountBoxes>, Failure> {
    let saved = store.preference(ACCOUNT_ORDER)?.unwrap_or_default();
    let order: Vec<&str> = saved.split(',').collect();
    let mut accounts = store.accounts()?;
    accounts.sort_by_key(|a| {
        order
            .iter()
            .position(|id| *id == a.id.0)
            .unwrap_or(usize::MAX)
    });
    accounts
        .into_iter()
        .map(|account| {
            let unread: HashMap<String, usize> =
                store.unread_counts(&account.id)?.into_iter().collect();
            let mut boxes: Vec<(usize, BoxDto)> = store
                .mailboxes(&account.id)?
                .into_iter()
                .filter_map(|m| {
                    let (rank, role, name) = match m.role {
                        Some(role) => {
                            let (rank, role) = role_slot(role)?;
                            (rank, Some(role), String::new())
                        }
                        None if m.name != m.id => (usize::MAX, None, printable(&m.name)),
                        None => return None,
                    };
                    Some((
                        rank,
                        BoxDto {
                            id: box_id(&account.id, &m.id),
                            unread: unread.get(&m.id).copied().unwrap_or(0),
                            role,
                            name,
                            place: Place::of(m.role),
                            color: m.color,
                        },
                    ))
                })
                .collect();
            boxes.sort_by_key(|(rank, _)| *rank); // stable: labels keep the store's name order
            Ok(AccountBoxes {
                id: account.id.0.clone(),
                email: printable(&account.email),
                boxes: boxes.into_iter().map(|(_, b)| b).collect(),
                colors: crate::session::label_colors(&account),
            })
        })
        .collect()
}

/// `emails` as `account_boxes` gives them. The ones that are not of an account are left out.
pub fn set_account_order(
    store: &(impl MessageStore + Preferences),
    emails: &[String],
) -> Result<(), Failure> {
    let accounts = store.accounts()?;
    let mut order: Vec<&str> = vec![];
    for email in emails {
        let account = accounts.iter().find(|a| printable(&a.email) == *email);
        if let Some(id) = account.map(|a| a.id.0.as_str())
            && !order.contains(&id)
        {
            order.push(id);
        }
    }
    store
        .set_preference(ACCOUNT_ORDER, &order.join(","))
        .map_err(Failure::from)
}

/// The scope of a view id from the window: one of ours, or a mailbox that exists in the store.
pub fn view_scope(store: &impl MessageStore, id: &str) -> Result<Scope, Failure> {
    if let Some(scope) = scope_of(id) {
        return Ok(scope.clone());
    }
    let unknown = || Failure::from("unknownView");
    let (account, mailbox) = split_box_id(id).ok_or_else(unknown)?;
    let account = AccountId(account.to_owned());
    let known = store.mailboxes(&account)?.iter().any(|m| m.id == mailbox);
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

fn sorts(store: &impl Preferences) -> Result<BTreeMap<String, Sort>, Failure> {
    let saved = store.preference(SORTS)?;
    Ok(saved
        .and_then(|json| serde_json::from_str(&json).ok())
        .unwrap_or_default())
}

pub fn sort_of(store: &impl Preferences, view: &str) -> Result<Sort, Failure> {
    Ok(sorts(store)?.get(view).copied().unwrap_or_default())
}

pub fn set_sort(
    store: &(impl MessageStore + Preferences),
    view: String,
    sort: Sort,
) -> Result<(), Failure> {
    view_scope(store, &view)?;
    let mut all = sorts(store)?;
    all.insert(view, sort);
    save_sorts(store, all)
}

/// Forgets what is kept about the views that no longer exist: their ids have the address of an
/// account.
pub fn prune_views(store: &(impl MessageStore + Preferences)) -> Result<(), Failure> {
    save_sorts(store, sorts(store)?)?;
    for key in [VIEW_ORDER, HIDDEN_VIEWS] {
        if let Some(saved) = store.preference(key)? {
            let kept = known(store, saved.split(','))?.join(",");
            store.set_preference(key, &kept)?;
        }
    }
    if let Some(saved) = store.preference(ACCOUNT_ORDER)? {
        let accounts = store.accounts()?;
        let kept: Vec<&str> = saved
            .split(',')
            .filter(|id| accounts.iter().any(|a| a.id.0 == *id))
            .collect();
        store.set_preference(ACCOUNT_ORDER, &kept.join(","))?;
    }
    Ok(())
}

fn save_sorts(
    store: &(impl MessageStore + Preferences),
    mut all: BTreeMap<String, Sort>,
) -> Result<(), Failure> {
    all.retain(|view, sort| *sort != Sort::default() && view_scope(store, view).is_ok());
    let json = serde_json::to_string(&all).map_err(Failure::storage)?;
    store.set_preference(SORTS, &json).map_err(Failure::from)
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
    /// Of who sent the latest message, as a `data:` address.
    pub photo: Option<String>,
    /// The name of the logo of a well-known brand (`nido_app::logos`).
    pub logo: Option<&'static str>,
    /// What kind of sender it is (`nido_app::senders`), for its icon.
    pub kind: Option<&'static str>,
    /// Address of the other side: the first participant who is not the account itself.
    pub address: String,
    pub subject: String,
    pub snippet: String,
    /// Unix seconds of the latest message.
    pub date: Option<i64>,
    pub messages: usize,
    pub unread: usize,
    pub starred: bool,
    pub muted: bool,
    /// It has a flag, which is not the star.
    pub flagged: bool,
    pub filed: Option<Filed>,
    /// View ids (`mb:…`, as in `BoxDto`) of the person's labels that some of its messages carry.
    pub labels: Vec<String>,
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

/// Who the replies to a message go to.
#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ReplyDto {
    /// Bare addresses a plain reply goes to.
    pub reply_to: String,
    pub reply_all: Option<Recipients>,
    /// `false` if it may ask for it and it is not known yet (`reply_recipients`).
    pub reply_known: bool,
}

pub fn reply_dto(h: &MessageHeader) -> ReplyDto {
    let own = own_address(&h.key.account);
    ReplyDto {
        reply_to: bare(&reply_to(h, own)),
        reply_all: everyone(h),
        reply_known: knows_reply_to(h, own),
    }
}

/// The rows of a list. `filed` looks at the whole conversation: a row may know only one message.
pub fn thread_dtos(
    store: &(impl MessageStore + Mutes + FlaggedThreads + PhotoStore + Preferences),
    threads: &[ThreadSummary],
) -> Result<Vec<ThreadDto>, Failure> {
    let mut boxes: HashMap<&AccountId, Vec<Mailbox>> = HashMap::new();
    let logos = Checked::load(store)?;
    threads
        .iter()
        .map(|t| {
            let account = &t.latest.key.account;
            if !boxes.contains_key(account) {
                boxes.insert(account, store.mailboxes(account)?);
            }
            let mut messages = store.thread(account, &t.id, None)?;
            if messages.is_empty() {
                // A result of the server that is not in the local copy.
                messages.push(t.latest.clone());
            }
            Ok(ThreadDto {
                filed: filed(&messages, &boxes[account]),
                labels: boxes[account]
                    .iter()
                    .filter(|b| is_label(b) && messages.iter().any(|h| h.mailboxes.contains(&b.id)))
                    .map(|b| box_id(account, &b.id))
                    .collect(),
                kind: kind(store, &t.latest)?,
                photo: photo_of(store, &t.latest)?,
                logo: logos.logo(&t.latest, now()),
                muted: store.is_muted(account, &t.id)?,
                flagged: store.has_thread_flag(account, &t.id)?,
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
        photo: None,
        logo: None,
        kind: None,
        labels: vec![],
        address,
        subject: printable(t.latest.subject.as_deref().unwrap_or("")),
        snippet: printable(t.latest.snippet.as_deref().unwrap_or("")),
        date: t.latest.date,
        messages: t.messages,
        unread: t.unread,
        starred: t.latest.flags.flagged,
        filed: None,
        muted: false,
        flagged: false,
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
    /// As in `ThreadDto`. Never for a message that is not from an account.
    pub photo: Option<String>,
    pub logo: Option<&'static str>,
    pub kind: Option<&'static str>,
    pub to: Vec<String>,
    #[serde(flatten)]
    pub reply: ReplyDto,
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
        photo: None,
        logo: None,
        kind: None,
        to: h.to.iter().map(who).collect(),
        reply: reply_dto(h),
        date: h.date,
        subject: printable(h.subject.as_deref().unwrap_or("")),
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
                    name: printable(a.filename.as_deref().unwrap_or("")),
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
                verified: false,
                key: MessageKey {
                    account: AccountId("a".into()),
                    id: "m1".into(),
                },
                mailboxes: vec![],
                message_id: None,
                references: vec![],
                subject: subject.map(Into::into),
                from,
                reply_to: None,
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
        assert_eq!(thread_dto(&summary(None, None)).subject, "");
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
            color: None,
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
        let json = serde_json::to_value(&dto).unwrap();
        assert_eq!(json["replyTo"], "ana@x.com");
        assert_eq!(json["replyKnown"], false);
        let all = dto.reply.reply_all.unwrap();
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
            color: None,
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
        prune_views(&store).unwrap();
        let kept = store.preference(SORTS).unwrap().unwrap();
        assert_eq!(kept, r#"{"sent":{"by":"size","reversed":true}}"#);
        // Back to the default one: nothing to keep.
        set_sort(&store, "sent".into(), Sort::default()).unwrap();
        assert_eq!(store.preference(SORTS).unwrap().unwrap(), "{}");
    }

    #[test]
    fn only_our_view_ids_are_accepted() {
        assert!(scope_of("inbox").is_some());
        assert!(scope_of("trash").is_some());
        assert!(scope_of("../x").is_none());
        assert!(scope_of("").is_none());
    }

    #[test]
    fn the_order_and_the_hidden_views_only_have_the_ones_that_exist() {
        use nido_domain::model::{Account, Mailbox, Secret};
        let store =
            nido_store::Store::open(":memory:".as_ref(), &Secret::new("0".repeat(64))).unwrap();
        let add = |email: &str| {
            let id = AccountId(format!("gmail:{email}"));
            store
                .save_account(&Account {
                    id: id.clone(),
                    email: email.into(),
                    provider: "gmail".into(),
                })
                .unwrap();
            let inbox = Mailbox {
                id: "INBOX".into(),
                name: "INBOX".into(),
                role: Some(MailboxRole::Inbox),
                color: None,
            };
            store.save_mailboxes(&id, &[inbox]).unwrap();
            id
        };
        let order =
            || -> Vec<String> { views(&store).unwrap().into_iter().map(|v| v.id).collect() };
        let strings = |ids: &[&str]| ids.iter().map(|i| i.to_string()).collect::<Vec<_>>();

        let groups = || -> Vec<String> {
            let boxes = account_boxes(&store).unwrap();
            boxes.into_iter().map(|a| a.email).collect()
        };

        // One account: no inbox of its own, and nothing is called «all».
        add("a@x.com");
        assert_eq!(order()[..2], ["inbox", "unread"]);
        assert_eq!(order().len(), VIEWS.len());
        assert!(views(&store).unwrap().iter().all(|v| !v.together));

        let b = add("b@x.com");
        let (mine, other) = ("mb:gmail:a@x.com/INBOX", "mb:gmail:b@x.com/INBOX");
        assert_eq!(order()[..4], ["inbox", mine, other, "unread"]);
        let all = views(&store).unwrap();
        assert!(all[0].together && !all[1].together);
        assert_eq!(all[2].name.as_deref(), Some("b@x.com"));

        // Nobody has chosen yet: only the usual ones are shown.
        let off = hidden_views(&store).unwrap();
        assert_eq!(off.len(), VIEWS.len() + 2 - USUAL_VIEWS.len());
        assert!(off.iter().any(|id| id == mine) && !off.iter().any(|id| usual(id)));

        assert_eq!(groups(), ["a@x.com", "b@x.com"]);
        set_account_order(&store, &strings(&["b@x.com", "nope", "b@x.com"])).unwrap();
        assert_eq!(groups(), ["b@x.com", "a@x.com"]);

        set_view_order(&store, &strings(&["spam", "../x", other, "spam"])).unwrap();
        assert_eq!(order()[..4], ["spam", other, "inbox", mine]);
        assert_eq!(order().len(), VIEWS.len() + 2);
        assert_eq!(views(&store).unwrap()[0].rank, VIEWS.len() + 1);

        set_hidden_views(
            &store,
            &strings(&["trash", "inbox", "../x", other, "trash"]),
        )
        .unwrap();
        assert_eq!(hidden_views(&store).unwrap(), ["trash", other]);

        store.remove_account(&b).unwrap();
        prune_views(&store).unwrap();
        let saved = |key| store.preference(key).unwrap().unwrap();
        assert_eq!(saved(VIEW_ORDER), "spam");
        assert_eq!(saved(HIDDEN_VIEWS), "trash");
        assert_eq!(saved(ACCOUNT_ORDER), "");
        assert_eq!(order()[..3], ["spam", "inbox", "unread"]);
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
