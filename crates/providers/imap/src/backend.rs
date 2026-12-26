//! The IMAP side: every `MailBackend` and `MailDrafts` operation, on one connection that is kept
//! while the backend lives and made again if it breaks.

use std::collections::BTreeSet;

use async_imap::imap_proto::NameAttribute;
use async_imap::types::{Fetch, Flag};
use futures::TryStreamExt;
use nido_domain::error::{Error, Result};
use nido_domain::model::{
    AccountId, Address, Attachment, Flags, Mailbox, MailboxRole, Message, MessageBody,
    MessageHeader, MessageKey, OutgoingAttachment, OutgoingMessage, SyncCursor, SyncPage,
};
use nido_domain::ports::{Authenticator, MailBackend, MailDrafts, MailSender};
use nido_domain::query::{Day, Place, Query, State, Term};
use nido_mail::build::{build_draft, build_message};
use nido_mail::mime::{Headers, parse_message, safe_filename, without_bcc};
use tokio::sync::{Mutex, MutexGuard};

use crate::conn::{self, Sess, failure};
use crate::cursor::{Cursor, Folder as FolderState};
use crate::ids::{message_id, parse_id, thread_of, valid_folder};
use crate::ranges::Ranges;
use crate::settings::ImapSettings;
use crate::utf7;

/// UIDs asked for in one go while a folder is first downloaded.
const SPAN: u32 = 500;
/// Messages in one page of an incremental sync.
const PAGE: usize = 500;
/// Folders of one account looked at. More than this is not a mailbox, it is a tree of lists.
const MAX_FOLDERS: usize = 100;
/// The biggest message that is read.
const MAX_RAW: usize = 64 * 1024 * 1024;
/// Folders a server-side search goes through.
const SEARCH_FOLDERS: usize = 20;

/// The longest any one operation may take (a big message on a slow line included).
const OP_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(300);

/// A server that stops answering must not hold the connection, and the window, for ever.
async fn within<T>(work: impl Future<Output = Result<T>>) -> Result<T> {
    tokio::time::timeout(OP_TIMEOUT, work)
        .await
        .unwrap_or_else(|_| Err(Error::Network("IMAP server did not answer in time".into())))
}

/// The longest search taken, in characters.
const MAX_QUERY: usize = 500;
const HEADERS: &str = "(UID FLAGS INTERNALDATE RFC822.SIZE BODY.PEEK[HEADER])";
const FULL: &str = "(UID FLAGS INTERNALDATE RFC822.SIZE BODY.PEEK[])";

pub struct ImapBackend<A> {
    auth: A,
    account: AccountId,
    settings: ImapSettings,
    session: Mutex<Option<Sess>>,
    #[cfg(test)]
    plain_port: Option<u16>,
}

struct Live<'a>(MutexGuard<'a, Option<Sess>>);

impl Live<'_> {
    fn s(&mut self) -> Result<&mut Sess> {
        self.0
            .as_mut()
            .ok_or_else(|| Error::Network("IMAP connection failed".into()))
    }

    /// A failed command may leave the connection in any state: a new one is made next time.
    fn done<T>(&mut self, result: Result<T>) -> Result<T> {
        if matches!(result, Err(Error::Network(_) | Error::Protocol(_))) {
            *self.0 = None;
        }
        result
    }
}

impl<A: Authenticator + Send + Sync> ImapBackend<A> {
    pub fn new(auth: A, account: AccountId, settings: ImapSettings) -> Result<Self> {
        settings.check()?;
        Ok(Self {
            auth,
            account,
            settings,
            session: Mutex::new(None),
            #[cfg(test)]
            plain_port: None,
        })
    }

    async fn connect(&self) -> Result<Sess> {
        let password = self.auth.access_token(&self.account).await?;
        #[cfg(test)]
        if let Some(port) = self.plain_port {
            let tcp = tokio::net::TcpStream::connect(("127.0.0.1", port))
                .await
                .map_err(conn::offline)?;
            return conn::login(
                conn::Stream::Plain(tcp),
                &self.settings.username,
                password.expose(),
            )
            .await;
        }
        conn::open(
            &self.settings.imap_host,
            self.settings.imap_port,
            &self.settings.username,
            password.expose(),
        )
        .await
    }

    async fn live(&self) -> Result<Live<'_>> {
        let mut guard = self.session.lock().await;
        if guard.is_none() {
            *guard = Some(self.connect().await?);
        }
        Ok(Live(guard))
    }

    fn check(&self, key: &MessageKey) -> Result<()> {
        (key.account == self.account)
            .then_some(())
            .ok_or(Error::NotFound)
    }

    fn key(&self, folder: &str, validity: u32, uid: u32) -> MessageKey {
        MessageKey {
            account: self.account.clone(),
            id: message_id(folder, validity, uid),
        }
    }

    fn header(&self, folder: &str, validity: u32, f: &Fetch, h: Headers) -> Option<MessageHeader> {
        let uid = f.uid?;
        let flags = f.flags().fold(Flags::default(), |mut acc, flag| {
            match flag {
                Flag::Seen => acc.seen = true,
                Flag::Flagged => acc.flagged = true,
                Flag::Answered => acc.answered = true,
                Flag::Draft => acc.draft = true,
                _ => {}
            }
            acc
        });
        let thread_id = thread_of(&h.references, None, h.message_id.as_deref());
        Some(MessageHeader {
            verified: false,
            key: self.key(folder, validity, uid),
            mailboxes: vec![folder.to_string()],
            date: f.internal_date().map(|d| d.timestamp()),
            flags,
            message_id: h.message_id,
            references: h.references,
            subject: h.subject,
            from: h.from,
            reply_to: Some(h.reply_to),
            to: h.to,
            cc: h.cc,
            thread_id,
            // Taking it from a part of the body means decoding it first: left for when it is read.
            snippet: None,
            size: f.size.map(u64::from),
        })
    }

    async fn headers(
        &self,
        s: &mut Sess,
        folder: &str,
        validity: u32,
        set: &str,
    ) -> Result<Vec<MessageHeader>> {
        let fetched: Vec<Fetch> = s
            .uid_fetch(set, HEADERS)
            .await
            .map_err(failure)?
            .try_collect()
            .await
            .map_err(failure)?;
        Ok(fetched
            .iter()
            .filter_map(|f| {
                let raw = f.header()?;
                self.header(folder, validity, f, parse_message(raw)?.headers)
            })
            .collect())
    }

    /// Opens a folder and says its UIDVALIDITY. A folder that is gone is `NotFound`.
    async fn open(s: &mut Sess, folder: &str) -> Result<(u32, u32)> {
        if !valid_folder(folder) {
            return Err(Error::NotFound);
        }
        let mailbox = s.select(folder).await.map_err(|e| match e {
            async_imap::error::Error::No(text) if is_missing(&text) => Error::NotFound,
            other => failure(other),
        })?;
        let validity = mailbox
            .uid_validity
            .ok_or_else(|| Error::Protocol("IMAP folder without UIDVALIDITY".into()))?;
        Ok((validity, mailbox.uid_next.unwrap_or(1)))
    }

    /// A message to work on: its folder open, and only if it is still the one the id means.
    async fn open_message(s: &mut Sess, id: &str) -> Result<u32> {
        let id = parse_id(id)?;
        let (validity, _) = Self::open(s, id.folder).await?;
        (validity == id.validity)
            .then_some(id.uid)
            .ok_or(Error::NotFound)
    }

    async fn fetch_full(&self, key: &MessageKey) -> Result<(Message, Vec<u8>)> {
        self.check(key)?;
        let id = parse_id(&key.id)?;
        let mut live = self.live().await?;
        let result = within(async {
            let s = live.s()?;
            let uid = Self::open_message(s, &key.id).await?;
            // The server could send any amount: its own word on the size comes first.
            let sizes: Vec<Fetch> = s
                .uid_fetch(uid.to_string(), "(UID RFC822.SIZE)")
                .await
                .map_err(failure)?
                .try_collect()
                .await
                .map_err(failure)?;
            if sizes
                .iter()
                .any(|f| f.size.is_some_and(|n| n as usize > MAX_RAW))
            {
                return Err(Error::Protocol("IMAP message too large".into()));
            }
            let fetched: Vec<Fetch> = s
                .uid_fetch(uid.to_string(), FULL)
                .await
                .map_err(failure)?
                .try_collect()
                .await
                .map_err(failure)?;
            let f = fetched
                .iter()
                .find(|f| f.uid == Some(uid))
                .ok_or(Error::NotFound)?;
            let raw = f.body().ok_or(Error::NotFound)?;
            if raw.len() > MAX_RAW {
                return Err(Error::Protocol("IMAP message too large".into()));
            }
            let parsed = parse_message(raw)
                .ok_or_else(|| Error::Protocol("unreadable IMAP message".into()))?;
            let header = self
                .header(id.folder, id.validity, f, parsed.headers)
                .ok_or(Error::NotFound)?;
            Ok((
                Message {
                    header,
                    body: parsed.body,
                    attachments: parsed.attachments,
                },
                raw.to_vec(),
            ))
        })
        .await;
        live.done(result)
    }

    async fn folders_of(s: &mut Sess) -> Result<Vec<Folder>> {
        let names: Vec<async_imap::types::Name> = s
            .list(Some(""), Some("*"))
            .await
            .map_err(failure)?
            .try_collect()
            .await
            .map_err(failure)?;
        Ok(names
            .iter()
            .filter(|n| !n.attributes().contains(&NameAttribute::NoSelect))
            .filter(|n| valid_folder(n.name()))
            .map(|n| Folder {
                raw: n.name().to_string(),
                name: utf7::decode(n.name()),
                role: role_of(n.attributes(), n.name()),
                synced: !n
                    .attributes()
                    .iter()
                    .any(|a| matches!(a, NameAttribute::All | NameAttribute::Flagged)),
            })
            .collect())
    }

    async fn folder_with(s: &mut Sess, role: MailboxRole) -> Result<String> {
        Self::folders_of(s)
            .await?
            .into_iter()
            .find(|f| f.role == Some(role))
            .map(|f| f.raw)
            .ok_or(Error::Unsupported("this account has no such folder"))
    }

    /// One step of the sync: the folder at the head of the queue, or the start of a new round.
    async fn step(
        &self,
        s: &mut Sess,
        cursor: &mut Cursor,
    ) -> Result<(Vec<MessageHeader>, Vec<MessageKey>)> {
        let mut removed = Vec::new();
        if cursor.queue.is_empty() {
            let listed: Vec<String> = Self::folders_of(s)
                .await?
                .into_iter()
                .filter(|f| f.synced)
                .map(|f| f.raw)
                .collect();
            let gone: Vec<String> = cursor
                .folders
                .keys()
                .filter(|k| !listed.contains(k))
                .cloned()
                .collect();
            for name in gone {
                if let Some(state) = cursor.folders.remove(&name) {
                    removed.extend(self.keys(&name, state.validity, &state.all));
                }
            }
            // Only these many are looked at, but the ones past them still exist.
            cursor.queue = listed.into_iter().take(MAX_FOLDERS).collect();
        }
        let Some(name) = cursor.queue.first().cloned() else {
            return Ok((Vec::new(), removed));
        };
        let state = cursor.folders.entry(name.clone()).or_default();
        let (changed, gone, done) = match self.sync_folder(s, &name, state).await {
            Ok(page) => page,
            // The folder was removed since it was listed.
            Err(Error::NotFound) => {
                let state = cursor.folders.remove(&name).unwrap_or_default();
                removed.extend(self.keys(&name, state.validity, &state.all));
                cursor.queue.remove(0);
                return Ok((Vec::new(), removed));
            }
            Err(e) => return Err(e),
        };
        removed.extend(gone);
        if done {
            cursor.queue.remove(0);
        }
        Ok((changed, removed))
    }

    fn keys(&self, folder: &str, validity: u32, uids: &Ranges) -> Vec<MessageKey> {
        uids.0
            .iter()
            .map(|&u| self.key(folder, validity, u))
            .collect()
    }

    /// Returns what changed, what is gone and whether the folder is finished for this round.
    async fn sync_folder(
        &self,
        s: &mut Sess,
        name: &str,
        state: &mut FolderState,
    ) -> Result<(Vec<MessageHeader>, Vec<MessageKey>, bool)> {
        let (validity, next) = Self::open(s, name).await?;
        let mut gone = Vec::new();
        if state.validity != validity {
            // The server numbered the folder again: nothing it had is the same message.
            gone = self.keys(name, state.validity, &state.all);
            *state = FolderState {
                validity,
                pending: next.saturating_sub(1),
                ..FolderState::default()
            };
        }
        if state.pending > 0 {
            let low = state.pending.saturating_sub(SPAN - 1).max(1);
            let changed = self
                .headers(s, name, validity, &format!("{low}:{}", state.pending))
                .await?;
            for h in &changed {
                if let Ok(id) = parse_id(&h.key.id) {
                    state.all.0.insert(id.uid);
                    if !h.flags.seen {
                        state.unseen.0.insert(id.uid);
                    }
                    if h.flags.flagged {
                        state.flagged.0.insert(id.uid);
                    }
                }
            }
            state.pending = low - 1;
            return Ok((changed, gone, false));
        }

        let all = Ranges(
            s.uid_search("ALL")
                .await
                .map_err(failure)?
                .into_iter()
                .collect(),
        );
        let unseen = Ranges(
            s.uid_search("UNSEEN")
                .await
                .map_err(failure)?
                .into_iter()
                .collect(),
        );
        let flagged = Ranges(
            s.uid_search("FLAGGED")
                .await
                .map_err(failure)?
                .into_iter()
                .collect(),
        );

        let vanished: Vec<u32> = state.all.0.difference(&all.0).copied().collect();
        gone.extend(vanished.iter().map(|&u| self.key(name, validity, u)));
        for u in &vanished {
            state.all.0.remove(u);
            state.unseen.0.remove(u);
            state.flagged.0.remove(u);
        }
        let mut todo: Vec<u32> = all
            .0
            .iter()
            .copied()
            .filter(|u| {
                !state.all.0.contains(u)
                    || unseen.0.contains(u) != state.unseen.0.contains(u)
                    || flagged.0.contains(u) != state.flagged.0.contains(u)
            })
            .collect();
        todo.sort_unstable_by(|a, b| b.cmp(a));
        let done = todo.len() <= PAGE;
        todo.truncate(PAGE);
        let mut changed = Vec::new();
        if !todo.is_empty() {
            let set = todo
                .iter()
                .map(u32::to_string)
                .collect::<Vec<_>>()
                .join(",");
            changed = self.headers(s, name, validity, &set).await?;
            // Also the ones whose headers could not be read: asking again would never end.
            for u in todo.iter().copied() {
                state.all.0.insert(u);
                set_member(&mut state.unseen.0, u, unseen.0.contains(&u));
                set_member(&mut state.flagged.0, u, flagged.0.contains(&u));
            }
        }
        Ok((changed, gone, done))
    }

    /// Moves a message to another folder, on the server that is open on it.
    async fn relocate(s: &mut Sess, uid: u32, to: &str) -> Result<()> {
        if !valid_folder(to) {
            return Err(Error::NotFound);
        }
        let caps = s.capabilities().await.map_err(failure)?;
        if caps.has_str("MOVE") {
            return s.uid_mv(uid.to_string(), to).await.map_err(failure);
        }
        // Without MOVE: copy and delete, which only expunges that one message with UIDPLUS.
        if !caps.has_str("UIDPLUS") {
            return Err(Error::Unsupported("moving messages on this server"));
        }
        s.uid_copy(uid.to_string(), to).await.map_err(failure)?;
        Self::delete(s, &[uid]).await
    }

    /// Deletes for good the messages of the open folder.
    async fn delete(s: &mut Sess, uids: &[u32]) -> Result<()> {
        if uids.is_empty() {
            return Ok(());
        }
        let set = uids
            .iter()
            .map(u32::to_string)
            .collect::<Vec<_>>()
            .join(",");
        let _: Vec<Fetch> = s
            .uid_store(&set, "+FLAGS.SILENT (\\Deleted)")
            .await
            .map_err(failure)?
            .try_collect()
            .await
            .map_err(failure)?;
        // Without UIDPLUS the expunge would take other deleted messages too: they stay marked.
        if s.capabilities().await.map_err(failure)?.has_str("UIDPLUS") {
            let _: Vec<u32> = s
                .uid_expunge(&set)
                .await
                .map_err(failure)?
                .try_collect()
                .await
                .map_err(failure)?;
        }
        Ok(())
    }

    /// The UIDs in `folder` of the draft whose `Message-ID` is `id`.
    async fn draft_uids(s: &mut Sess, folder: &str, id: &str) -> Result<Vec<u32>> {
        Self::open(s, folder).await?;
        let found = s
            .uid_search(format!("HEADER Message-ID \"{}\"", draft_id(id)?))
            .await
            .map_err(failure)?;
        let mut uids: Vec<u32> = found.into_iter().collect();
        uids.sort_unstable();
        Ok(uids)
    }

    /// Puts a copy of what was sent in the Sent folder. The message has gone: if this fails, it
    /// has still gone, so nothing is reported.
    async fn keep_sent(&self, raw: &[u8]) {
        let Ok(mut live) = self.live().await else {
            return;
        };
        let result = within(async {
            let s = live.s()?;
            let folder = Self::folder_with(s, MailboxRole::Sent).await?;
            s.append(&folder, Some("(\\Seen)"), None, raw)
                .await
                .map_err(failure)
        })
        .await;
        let _ = live.done(result);
    }
}

/// A `NO` to opening a folder that says it is not there. Any other refusal (busy, no permission
/// for now) is not the folder going away, and must not take its messages with it.
fn is_missing(text: &str) -> bool {
    let text = text.to_uppercase();
    [
        "NONEXISTENT",
        "NO SUCH",
        "DOES NOT EXIST",
        "DOESN'T EXIST",
        "UNKNOWN MAILBOX",
        "NOT FOUND",
    ]
    .iter()
    .any(|k| text.contains(k))
}

fn set_member(set: &mut BTreeSet<u32>, uid: u32, member: bool) {
    if member {
        set.insert(uid);
    } else {
        set.remove(&uid);
    }
}

struct Folder {
    raw: String,
    name: String,
    role: Option<MailboxRole>,
    /// Looked at by the sync. A folder that shows messages that are in others is not.
    synced: bool,
}

fn role_of(attributes: &[NameAttribute<'_>], raw: &str) -> Option<MailboxRole> {
    if raw.eq_ignore_ascii_case("INBOX") {
        return Some(MailboxRole::Inbox);
    }
    for a in attributes {
        let role = match a {
            NameAttribute::Sent => MailboxRole::Sent,
            NameAttribute::Drafts => MailboxRole::Drafts,
            NameAttribute::Trash => MailboxRole::Trash,
            NameAttribute::Junk => MailboxRole::Junk,
            NameAttribute::Archive => MailboxRole::Archive,
            NameAttribute::All => MailboxRole::All,
            _ => continue,
        };
        return Some(role);
    }
    // No special-use attributes: the usual names, last segment, any case.
    let decoded = utf7::decode(raw);
    let last = decoded
        .rsplit(['/', '.'])
        .next()
        .unwrap_or(&decoded)
        .to_lowercase();
    match last.as_str() {
        "sent" | "sent items" | "sent mail" | "enviados" => Some(MailboxRole::Sent),
        "drafts" | "borradores" => Some(MailboxRole::Drafts),
        "trash" | "deleted items" | "deleted messages" | "papelera" => Some(MailboxRole::Trash),
        "junk" | "spam" | "junk e-mail" | "correo no deseado" => Some(MailboxRole::Junk),
        "archive" | "archives" | "archivo" => Some(MailboxRole::Archive),
        _ => None,
    }
}

/// The id of a draft is its `Message-ID` without the angle brackets. It goes inside a search, so it
/// has no quote, backslash or space in it.
pub(crate) fn draft_id(id: &str) -> Result<&str> {
    let ok = (1..=200).contains(&id.len())
        && id.bytes().all(|b| {
            b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b'_' | b'@' | b'+' | b'=' | b'%')
        });
    ok.then_some(id).ok_or(Error::NotFound)
}

/// What a search term looks like to the server: quoted, so it cannot end the command. `None` for
/// text outside ASCII, which would need a literal, and the client does not send them.
fn quoted(query: &str) -> Option<String> {
    let ok = !query.is_empty()
        && query.len() <= 200
        && query.chars().all(|c| c.is_ascii() && !c.is_ascii_control());
    ok.then(|| format!("\"{}\"", query.replace('\\', "\\\\").replace('"', "\\\"")))
}

/// The `SEARCH` that finds `query` in `folder`. `None` if nothing in it can be there, or the server
/// cannot look for it: the local search still finds what is kept here.
fn criteria(query: &Query, folder: &Folder) -> Option<String> {
    let mut groups = query.any.iter().filter_map(|g| group(g, folder));
    let first = groups.next()?;
    Some(groups.fold(first, |all, g| format!("OR ({all}) ({g})")))
}

fn group(terms: &[Term], folder: &Folder) -> Option<String> {
    let mut hidden = matches!(folder.role, Some(MailboxRole::Trash | MailboxRole::Junk));
    let mut keys = Vec::new();
    for term in terms {
        keys.push(match term {
            Term::Text(t) => format!("TEXT {}", quoted(t)?),
            Term::From(t) => format!("FROM {}", quoted(t)?),
            Term::To(t) => {
                let t = quoted(t)?;
                format!("OR TO {t} CC {t}")
            }
            Term::Subject(t) => format!("SUBJECT {}", quoted(t)?),
            Term::In(Place::Role(role)) if folder.role == Some(*role) => {
                hidden = false;
                continue;
            }
            Term::In(Place::Named(name)) if folder.name.to_lowercase() == name.to_lowercase() => {
                continue;
            }
            Term::In(_) => return None,
            Term::Before(day) => format!("BEFORE {}", imap_day(*day)?),
            Term::Since(day) => format!("SINCE {}", imap_day(*day)?),
            Term::Is(State::Read) => "SEEN".into(),
            Term::Is(State::Unread) => "UNSEEN".into(),
            Term::Is(State::Starred) => "FLAGGED".into(),
            // Only nido knows the first one, and there is no key for the second.
            Term::Is(State::Flagged) | Term::HasAttachment => return None,
        });
    }
    if hidden {
        return None;
    }
    if keys.is_empty() {
        keys.push("ALL".into());
    }
    Some(keys.join(" "))
}

fn imap_day(day: Day) -> Option<String> {
    const MONTHS: [&str; 12] = [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ];
    let month = MONTHS.get(usize::from(day.month).checked_sub(1)?)?;
    Some(format!("{}-{month}-{:04}", day.day, day.year))
}

impl<A: Authenticator + Send + Sync> MailBackend for ImapBackend<A> {
    async fn list_mailboxes(&self) -> Result<Vec<Mailbox>> {
        let mut live = self.live().await?;
        let result = within(Self::folders_of(live.s()?)).await;
        let folders = live.done(result)?;
        Ok(folders
            .into_iter()
            .filter(|f| f.synced)
            .map(|f| Mailbox {
                id: f.raw,
                name: f.name,
                role: f.role,
                color: None,
            })
            .collect())
    }

    async fn sync(&self, cursor: Option<&SyncCursor>) -> Result<SyncPage> {
        let mut cursor = match cursor {
            Some(c) => Cursor::parse(c)?,
            None => Cursor::new(),
        };
        let mut live = self.live().await?;
        let result = within(self.step(live.s()?, &mut cursor)).await;
        let (changed, removed) = live.done(result)?;
        Ok(SyncPage {
            changed,
            removed,
            has_more: !cursor.queue.is_empty(),
            cursor: cursor.write()?,
        })
    }

    async fn fetch_message(&self, key: &MessageKey) -> Result<Message> {
        Ok(self.fetch_full(key).await?.0)
    }

    async fn fetch_original(&self, key: &MessageKey) -> Result<Attachment> {
        let (message, raw) = self.fetch_full(key).await?;
        let subject = message.header.subject.unwrap_or_default();
        let name = safe_filename(&subject).unwrap_or_else(|| "message".into());
        Ok(Attachment {
            filename: Some(format!("{name}.eml")),
            content_type: "message/rfc822".into(),
            data: without_bcc(&raw),
        })
    }

    async fn modify(&self, key: &MessageKey, change: &nido_domain::model::Change) -> Result<()> {
        self.check(key)?;
        let id = parse_id(&key.id)?;
        // A message is in one folder, so adding it to another one is moving it there, and taking
        // it out of its own (with nowhere else to go) is archiving it.
        let (to, archive) = match (change.add.as_slice(), change.remove.as_slice()) {
            ([], remove) => (None, remove.iter().any(|f| f == id.folder)),
            ([to], _) if to != id.folder => (Some(to.as_str()), false),
            ([_], _) => (None, false),
            _ => return Err(Error::Unsupported("labels on IMAP accounts")),
        };
        let mut live = self.live().await?;
        let result = within(async {
            let s = live.s()?;
            let uid = Self::open_message(s, &key.id).await?;
            for (wanted, flag) in [(change.seen, "\\Seen"), (change.flagged, "\\Flagged")] {
                if let Some(on) = wanted {
                    let query = format!("{}FLAGS.SILENT ({flag})", if on { "+" } else { "-" });
                    let _: Vec<Fetch> = s
                        .uid_store(uid.to_string(), query)
                        .await
                        .map_err(failure)?
                        .try_collect()
                        .await
                        .map_err(failure)?;
                }
            }
            match to {
                Some(to) => Self::relocate(s, uid, to).await,
                None if archive => {
                    let folder = Self::folder_with(s, MailboxRole::Archive).await?;
                    Self::relocate(s, uid, &folder).await
                }
                None => Ok(()),
            }
        })
        .await;
        live.done(result)
    }

    async fn trash(&self, key: &MessageKey) -> Result<()> {
        self.check(key)?;
        let mut live = self.live().await?;
        let result = within(async {
            let s = live.s()?;
            let trash = Self::folder_with(s, MailboxRole::Trash).await?;
            if parse_id(&key.id)?.folder == trash {
                return Ok(());
            }
            let uid = Self::open_message(s, &key.id).await?;
            Self::relocate(s, uid, &trash).await
        })
        .await;
        live.done(result)
    }

    async fn search(&self, query: &str, limit: usize) -> Result<Vec<MessageHeader>> {
        if query.chars().count() > MAX_QUERY {
            return Err(Error::Protocol("the search is too long".into()));
        }
        let query = Query::parse(query);
        if query.any.is_empty() {
            return Ok(Vec::new());
        }
        let mut live = self.live().await?;
        let result = within(async {
            let s = live.s()?;
            let folders = Self::folders_of(s).await?;
            let mut found = Vec::new();
            let looked = folders
                .iter()
                .filter(|f| f.synced)
                .filter_map(|f| Some((f, criteria(&query, f)?)))
                .take(SEARCH_FOLDERS);
            for (folder, criteria) in looked {
                let (validity, _) = Self::open(s, &folder.raw).await?;
                let mut uids: Vec<u32> = s
                    .uid_search(criteria)
                    .await
                    .map_err(failure)?
                    .into_iter()
                    .collect();
                uids.sort_unstable_by(|a, b| b.cmp(a));
                uids.truncate(limit);
                if !uids.is_empty() {
                    let set = uids
                        .iter()
                        .map(u32::to_string)
                        .collect::<Vec<_>>()
                        .join(",");
                    found.extend(self.headers(s, &folder.raw, validity, &set).await?);
                }
            }
            found.sort_by_key(|h| std::cmp::Reverse(h.date));
            found.truncate(limit);
            Ok(found)
        })
        .await;
        live.done(result)
    }
}

impl<A: Authenticator + Send + Sync> MailSender for ImapBackend<A> {
    async fn send(&self, message: &OutgoingMessage) -> Result<()> {
        let raw = build_message(message)?;
        let password = self.auth.access_token(&self.account).await?;
        crate::smtp::send(&self.settings, &password, message, &raw).await?;
        if self.settings.save_sent {
            self.keep_sent(&raw).await;
        }
        Ok(())
    }
}

/// The draft with its `Message-ID` set, so that saving again keeps the same id.
fn with_id(raw: &[u8], id: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(raw.len() + 64);
    let (mut in_headers, mut skipping, mut set) = (true, false, false);
    for line in raw.split_inclusive(|&b| b == b'\n') {
        in_headers &= !matches!(line, b"\n" | b"\r\n");
        if in_headers && !line.starts_with(b" ") && !line.starts_with(b"\t") {
            let name = line
                .split(|&b| b == b':')
                .next()
                .unwrap_or_default()
                .trim_ascii();
            skipping = name.eq_ignore_ascii_case(b"message-id");
            if skipping && !set {
                out.extend_from_slice(format!("Message-ID: <{id}>\r\n").as_bytes());
                set = true;
            }
        }
        if !(in_headers && skipping) {
            if !in_headers && !set {
                out.extend_from_slice(format!("Message-ID: <{id}>\r\n").as_bytes());
                // The blank line that ends the headers was already written by the line itself.
                set = true;
            }
            out.extend_from_slice(line);
        }
    }
    out
}

impl<A: Authenticator + Send + Sync> MailDrafts for ImapBackend<A> {
    async fn save_draft(&self, id: Option<&str>, message: &OutgoingMessage) -> Result<String> {
        let built = build_draft(message)?;
        let id = match id {
            Some(id) => draft_id(id)?.to_string(),
            None => {
                let parsed = parse_message(&built).ok_or(Error::NotFound)?;
                let own = parsed.headers.message_id.unwrap_or_default();
                draft_id(own.trim_matches(['<', '>']))?.to_string()
            }
        };
        let raw = with_id(&built, &id);
        let mut live = self.live().await?;
        let replacing = id_given(&built, &id);
        let result = within(async {
            let s = live.s()?;
            let folder = Self::folder_with(s, MailboxRole::Drafts).await?;
            let old = if replacing {
                let old = Self::draft_uids(s, &folder, &id).await?;
                if old.is_empty() {
                    return Err(Error::NotFound);
                }
                old
            } else {
                Vec::new()
            };
            s.append(&folder, Some("(\\Draft \\Seen)"), None, &raw)
                .await
                .map_err(failure)?;
            // The old copy goes after the new one is safe.
            Self::open(s, &folder).await?;
            Self::delete(s, &old).await
        })
        .await;
        live.done(result)?;
        Ok(id)
    }

    async fn send_draft(&self, id: &str, message: &OutgoingMessage) -> Result<()> {
        let id = draft_id(id)?;
        let mut live = self.live().await?;
        let found = within(async {
            let s = live.s()?;
            let folder = Self::folder_with(s, MailboxRole::Drafts).await?;
            let uids = Self::draft_uids(s, &folder, id).await?;
            (!uids.is_empty())
                .then_some((folder, uids))
                .ok_or(Error::NotFound)
        })
        .await;
        let (folder, uids) = live.done(found)?;
        drop(live);
        self.send(message).await?;
        // Sent: the draft's work is done, and a failure here must not look like a failed send.
        if let Ok(mut live) = self.live().await {
            let result = within(async {
                let s = live.s()?;
                Self::open(s, &folder).await?;
                Self::delete(s, &uids).await
            })
            .await;
            let _ = live.done(result);
        }
        Ok(())
    }

    async fn delete_draft(&self, id: &str) -> Result<()> {
        let id = draft_id(id)?;
        let mut live = self.live().await?;
        let result = within(async {
            let s = live.s()?;
            let folder = Self::folder_with(s, MailboxRole::Drafts).await?;
            let uids = Self::draft_uids(s, &folder, id).await?;
            if uids.is_empty() {
                return Err(Error::NotFound);
            }
            Self::delete(s, &uids).await
        })
        .await;
        live.done(result)
    }

    async fn open_draft(&self, key: &MessageKey) -> Result<(String, OutgoingMessage)> {
        let (m, raw) = self.fetch_full(key).await?;
        let bcc = parse_message(&raw)
            .map(|p| p.headers.bcc)
            .unwrap_or_default();
        let h = &m.header;
        let own = h.message_id.clone().unwrap_or_default();
        let id = draft_id(own.trim_matches(['<', '>']))?.to_string();
        let message = OutgoingMessage {
            from: h.from.clone().unwrap_or(Address {
                name: None,
                email: String::new(),
            }),
            to: h.to.clone(),
            cc: h.cc.clone(),
            bcc,
            reply_to: h.reply_to.clone().unwrap_or_default(),
            subject: h.subject.clone().unwrap_or_default(),
            body: MessageBody {
                text: Some(m.body.text.clone().unwrap_or_default()),
                html: m.body.html.clone().filter(|_| m.body.html.is_some()),
            },
            in_reply_to: h.references.last().cloned(),
            thread_id: None,
            references: h.references.clone(),
            attachments: m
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

/// Whether `id` is not the one the draft was just built with (so it is a replacement).
fn id_given(built: &[u8], id: &str) -> bool {
    parse_message(built)
        .and_then(|p| p.headers.message_id)
        .is_none_or(|own| own.trim_matches(['<', '>']) != id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::settings::SmtpSecurity;
    use nido_domain::model::{Change, Secret};
    use std::sync::{Arc, Mutex as StdMutex};
    use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
    use tokio::net::TcpListener;

    struct Fixed;
    impl Authenticator for Fixed {
        async fn access_token(&self, _: &AccountId) -> Result<Secret> {
            Ok(Secret::new("secreto"))
        }
    }

    #[derive(Clone)]
    struct Msg {
        uid: u32,
        seen: bool,
        flagged: bool,
        raw: String,
    }

    struct Box_ {
        name: String,
        special: &'static str,
        validity: u32,
        msgs: Vec<Msg>,
    }

    type Server = Arc<StdMutex<Vec<Box_>>>;

    fn mail(uid: u32, subject: &str, refs: &str) -> Msg {
        Msg {
            uid,
            seen: false,
            flagged: false,
            raw: format!(
                "Message-ID: <m{uid}@x>\r\n{refs}Subject: {subject}\r\nFrom: A <a@example.com>\r\nTo: me@example.com\r\n\r\ncuerpo {uid}\r\n"
            ),
        }
    }

    fn uids_of(set: &str) -> Vec<u32> {
        set.split(',')
            .flat_map(|p| match p.split_once(':') {
                Some((a, b)) => (a.parse().unwrap()..=b.parse().unwrap()).collect::<Vec<u32>>(),
                None => vec![p.parse().unwrap()],
            })
            .collect()
    }

    /// An IMAP server of pretend: enough of the protocol for what the backend says.
    async fn serve(boxes: Vec<Box_>) -> (u16, Server, Arc<StdMutex<Vec<String>>>) {
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let state: Server = Arc::new(StdMutex::new(boxes));
        let log = Arc::new(StdMutex::new(Vec::new()));
        let (shared, commands) = (state.clone(), log.clone());
        tokio::spawn(async move {
            loop {
                let (stream, _) = listener.accept().await.unwrap();
                let (shared, commands) = (shared.clone(), commands.clone());
                tokio::spawn(async move {
                    let (read, mut write) = stream.into_split();
                    let mut read = BufReader::new(read);
                    write.write_all(b"* OK ready\r\n").await.unwrap();
                    let mut open = String::new();
                    let mut line = String::new();
                    while read.read_line(&mut line).await.unwrap() > 0 {
                        let command = line.trim_end().to_string();
                        line.clear();
                        commands.lock().unwrap().push(command.clone());
                        let (tag, rest) = command.split_once(' ').unwrap();
                        let upper = rest.to_uppercase();
                        let reply = (|| -> std::result::Result<(String, Vec<u8>), String> {
                            let mut out = String::new();
                            let mut bytes: Vec<u8> = Vec::new();
                            let mut boxes = shared.lock().unwrap();
                            if upper.starts_with("LOGIN") {
                                // Only the password the test gives.
                                if !rest.contains("secreto") {
                                    return Err(format!("{tag} NO bad login\r\n"));
                                }
                            } else if upper.starts_with("CAPABILITY") {
                                out.push_str("* CAPABILITY IMAP4rev1 MOVE UIDPLUS\r\n");
                            } else if upper.starts_with("LIST") {
                                for b in boxes.iter() {
                                    out.push_str(&format!(
                                        "* LIST ({}) \"/\" \"{}\"\r\n",
                                        b.special, b.name
                                    ));
                                }
                            } else if upper.starts_with("SELECT") {
                                let name = rest.split('"').nth(1).unwrap_or("").to_string();
                                match boxes.iter().find(|b| b.name == name) {
                                    None => {
                                        return Err(format!("{tag} NO no such mailbox\r\n"));
                                    }
                                    Some(b) => {
                                        let next =
                                            b.msgs.iter().map(|m| m.uid).max().unwrap_or(0) + 1;
                                        out.push_str(&format!(
                                        "* {} EXISTS\r\n* OK [UIDVALIDITY {}] x\r\n* OK [UIDNEXT {}] x\r\n",
                                        b.msgs.len(),
                                        b.validity,
                                        next
                                    ));
                                        open = name;
                                    }
                                }
                            } else if upper.starts_with("UID SEARCH") {
                                let b = boxes.iter().find(|b| b.name == open).unwrap();
                                let hits: Vec<String> = b
                                    .msgs
                                    .iter()
                                    .filter(|m| {
                                        if upper.ends_with("UNSEEN") {
                                            !m.seen
                                        } else if upper.ends_with("FLAGGED") {
                                            m.flagged
                                        } else if let Some(t) = upper.split("TEXT ").nth(1) {
                                            m.raw.to_uppercase().contains(t.trim_matches('"'))
                                        } else {
                                            true
                                        }
                                    })
                                    .map(|m| m.uid.to_string())
                                    .collect();
                                out.push_str(&format!("* SEARCH {}\r\n", hits.join(" ")));
                            } else if upper.starts_with("UID FETCH") {
                                let set = rest.split(' ').nth(2).unwrap();
                                let full = upper.contains("BODY.PEEK[]");
                                let b = boxes.iter().find(|b| b.name == open).unwrap();
                                for (i, m) in b.msgs.iter().enumerate() {
                                    if !uids_of(set).contains(&m.uid) {
                                        continue;
                                    }
                                    let part = if full {
                                        m.raw.clone()
                                    } else {
                                        m.raw.split("\r\n\r\n").next().unwrap().to_string()
                                            + "\r\n\r\n"
                                    };
                                    let flags = [
                                        m.seen.then_some("\\Seen"),
                                        m.flagged.then_some("\\Flagged"),
                                    ]
                                    .into_iter()
                                    .flatten()
                                    .collect::<Vec<_>>()
                                    .join(" ");
                                    bytes.extend_from_slice(
                                    format!(
                                        "* {} FETCH (UID {} FLAGS ({flags}) INTERNALDATE \"17-Jul-2024 02:44:25 +0000\" RFC822.SIZE {} BODY[{}] {{{}}}\r\n",
                                        i + 1,
                                        m.uid,
                                        m.raw.len(),
                                        if full { "" } else { "HEADER" },
                                        part.len()
                                    )
                                    .as_bytes(),
                                );
                                    bytes.extend_from_slice(part.as_bytes());
                                    bytes.extend_from_slice(b")\r\n");
                                }
                            } else if upper.starts_with("UID STORE") {
                                let parts: Vec<&str> = rest.split(' ').collect();
                                let on = parts[3].starts_with('+');
                                let flag = parts[4..].join(" ").to_uppercase();
                                let b = boxes.iter_mut().find(|b| b.name == open).unwrap();
                                for m in b
                                    .msgs
                                    .iter_mut()
                                    .filter(|m| uids_of(parts[2]).contains(&m.uid))
                                {
                                    if flag.contains("SEEN") {
                                        m.seen = on;
                                    }
                                    if flag.contains("FLAGGED") {
                                        m.flagged = on;
                                    }
                                }
                            } else if upper.starts_with("UID MOVE") {
                                let parts: Vec<&str> = rest.split(' ').collect();
                                let to = parts[3].trim_matches('"').to_string();
                                let from = boxes.iter().position(|b| b.name == open).unwrap();
                                let uid = parts[2].parse::<u32>().unwrap();
                                let at =
                                    boxes[from].msgs.iter().position(|m| m.uid == uid).unwrap();
                                let mut moved = boxes[from].msgs.remove(at);
                                let target = boxes.iter_mut().find(|b| b.name == to).unwrap();
                                moved.uid =
                                    target.msgs.iter().map(|m| m.uid).max().unwrap_or(0) + 1;
                                target.msgs.push(moved);
                            } else if upper.starts_with("LOGOUT") {
                                return Err(format!("* BYE\r\n{tag} OK bye\r\n"));
                            }
                            Ok((out, bytes))
                        })();
                        match reply {
                            Ok((out, bytes)) => {
                                write.write_all(out.as_bytes()).await.unwrap();
                                write.write_all(&bytes).await.unwrap();
                                write
                                    .write_all(format!("{tag} OK done\r\n").as_bytes())
                                    .await
                                    .unwrap();
                            }
                            Err(text) => {
                                write.write_all(text.as_bytes()).await.unwrap();
                                if text.contains("BYE") {
                                    return;
                                }
                            }
                        }
                    }
                });
            }
        });
        (port, state, log)
    }

    fn folder(name: &str, special: &'static str, msgs: Vec<Msg>) -> Box_ {
        Box_ {
            name: name.into(),
            special,
            validity: 1,
            msgs,
        }
    }

    fn backend(port: u16) -> ImapBackend<Fixed> {
        let settings = ImapSettings {
            imap_host: "127.0.0.1".into(),
            imap_port: port,
            smtp_host: "smtp.example.com".into(),
            smtp_port: 465,
            smtp_security: SmtpSecurity::Tls,
            username: "me@example.com".into(),
            save_sent: false,
        };
        let mut b = ImapBackend::new(Fixed, crate::account_id("me@example.com"), settings).unwrap();
        b.plain_port = Some(port);
        b
    }

    /// Syncs until the core would stop asking. Returns every page.
    async fn round(
        b: &ImapBackend<Fixed>,
        mut cursor: Option<SyncCursor>,
    ) -> (Vec<SyncPage>, SyncCursor) {
        let mut pages = Vec::new();
        loop {
            let page = b.sync(cursor.as_ref()).await.unwrap();
            cursor = Some(page.cursor.clone());
            let more = page.has_more;
            pages.push(page);
            if !more {
                return (pages, cursor.unwrap());
            }
        }
    }

    fn two_folders() -> Vec<Box_> {
        vec![
            folder(
                "INBOX",
                "\\HasNoChildren",
                vec![
                    mail(1, "uno", ""),
                    mail(2, "dos", "References: <m1@x>\r\n"),
                    mail(3, "tres", ""),
                ],
            ),
            folder(
                "Sent",
                "\\Sent",
                vec![mail(1, "enviado", "References: <m1@x>\r\n")],
            ),
        ]
    }

    #[tokio::test]
    async fn it_lists_folders_with_their_roles() {
        let (port, _, _) = serve(two_folders()).await;
        let list = backend(port).list_mailboxes().await.unwrap();
        let roles: Vec<_> = list.iter().map(|m| (m.id.as_str(), m.role)).collect();
        assert_eq!(
            roles,
            [
                ("INBOX", Some(MailboxRole::Inbox)),
                ("Sent", Some(MailboxRole::Sent))
            ]
        );
    }

    #[tokio::test]
    async fn the_original_message_is_named_after_its_subject() {
        let (port, _, _) = serve(two_folders()).await;
        let b = backend(port);
        let page = b.sync(None).await.unwrap();
        let wanted = |h: &&MessageHeader| h.subject.as_deref() == Some("dos");
        let key = &page.changed.iter().find(wanted).unwrap().key;
        let file = b.fetch_original(key).await.unwrap();
        assert_eq!(file.filename.as_deref(), Some("dos.eml"));
        assert!(file.data.ends_with(b"cuerpo 2\r\n"));
    }

    #[tokio::test]
    async fn the_first_sync_downloads_each_folder_and_threads_replies_together() {
        let (port, _, _) = serve(two_folders()).await;
        let b = backend(port);
        let (pages, _) = round(&b, None).await;
        let all: Vec<&MessageHeader> = pages.iter().flat_map(|p| &p.changed).collect();
        assert_eq!(all.len(), 4);
        assert!(pages.iter().all(|p| p.removed.is_empty()));
        let thread = |subject: &str| {
            all.iter()
                .find(|h| h.subject.as_deref() == Some(subject))
                .unwrap()
                .thread_id
                .clone()
        };
        assert_eq!(thread("uno"), thread("dos"));
        assert_eq!(thread("uno"), thread("enviado"));
        assert_ne!(thread("uno"), thread("tres"));
        let first = &all[0];
        assert!(first.key.id.starts_with("1:"));
        assert_eq!(first.mailboxes.len(), 1);
        assert_eq!(first.date, Some(1_721_184_265));
    }

    #[tokio::test]
    async fn the_next_sync_brings_only_what_changed() {
        let (port, server, _) = serve(two_folders()).await;
        let b = backend(port);
        let (_, cursor) = round(&b, None).await;
        {
            let mut s = server.lock().unwrap();
            s[0].msgs.push(mail(4, "cuatro", ""));
            s[0].msgs.remove(0); // uid 1 is gone
            s[0].msgs[0].seen = true; // uid 2 was read elsewhere
        }
        let (pages, cursor) = round(&b, Some(cursor)).await;
        let changed: Vec<_> = pages.iter().flat_map(|p| &p.changed).collect();
        let removed: Vec<_> = pages
            .iter()
            .flat_map(|p| &p.removed)
            .map(|k| k.id.as_str())
            .collect();
        let mut subjects: Vec<_> = changed
            .iter()
            .filter_map(|h| h.subject.as_deref())
            .collect();
        subjects.sort_unstable();
        assert_eq!(subjects, ["cuatro", "dos"]);
        assert!(
            changed
                .iter()
                .find(|h| h.subject.as_deref() == Some("dos"))
                .unwrap()
                .flags
                .seen
        );
        assert_eq!(removed, ["1:1:INBOX"]);
        // Nothing happened since: nothing comes.
        let (pages, _) = round(&b, Some(cursor)).await;
        assert!(
            pages
                .iter()
                .all(|p| p.changed.is_empty() && p.removed.is_empty())
        );
    }

    #[tokio::test]
    async fn a_folder_numbered_again_replaces_what_it_had() {
        let (port, server, _) = serve(two_folders()).await;
        let b = backend(port);
        let (_, cursor) = round(&b, None).await;
        {
            let mut s = server.lock().unwrap();
            s[0].validity = 2;
            s[0].msgs = vec![mail(1, "nuevo", "")];
        }
        let (pages, _) = round(&b, Some(cursor)).await;
        let removed: Vec<_> = pages
            .iter()
            .flat_map(|p| &p.removed)
            .map(|k| k.id.clone())
            .collect();
        assert_eq!(removed.len(), 3);
        assert!(removed.iter().all(|id| id.starts_with("1:")));
        let changed: Vec<_> = pages.iter().flat_map(|p| &p.changed).collect();
        assert_eq!(changed.len(), 1);
        assert!(changed[0].key.id.starts_with("2:1:"));
    }

    #[tokio::test]
    async fn a_folder_that_disappears_takes_its_messages_with_it() {
        let (port, server, _) = serve(two_folders()).await;
        let b = backend(port);
        let (_, cursor) = round(&b, None).await;
        server.lock().unwrap().remove(1);
        let (pages, _) = round(&b, Some(cursor)).await;
        let removed: Vec<_> = pages
            .iter()
            .flat_map(|p| &p.removed)
            .map(|k| k.id.as_str())
            .collect();
        assert_eq!(removed, ["1:1:Sent"]);
    }

    #[tokio::test]
    async fn it_reads_a_message_whole_and_refuses_an_old_numbering() {
        let (port, server, _) = serve(two_folders()).await;
        let b = backend(port);
        let key = MessageKey {
            account: crate::account_id("me@example.com"),
            id: "1:2:INBOX".into(),
        };
        let m = b.fetch_message(&key).await.unwrap();
        assert_eq!(m.header.subject.as_deref(), Some("dos"));
        assert_eq!(m.body.text.as_deref().map(str::trim), Some("cuerpo 2"));
        server.lock().unwrap()[0].validity = 5;
        assert!(matches!(b.fetch_message(&key).await, Err(Error::NotFound)));
        let other = MessageKey {
            account: AccountId("imap:x@y".into()),
            id: key.id.clone(),
        };
        assert!(matches!(
            b.fetch_message(&other).await,
            Err(Error::NotFound)
        ));
    }

    #[tokio::test]
    async fn it_marks_moves_and_refuses_what_has_no_folder() {
        let (port, server, _) = serve(two_folders()).await;
        let b = backend(port);
        let key = MessageKey {
            account: crate::account_id("me@example.com"),
            id: "1:3:INBOX".into(),
        };
        b.modify(
            &key,
            &Change {
                seen: Some(true),
                flagged: Some(true),
                ..Change::default()
            },
        )
        .await
        .unwrap();
        assert!(
            server.lock().unwrap()[0].msgs[2].seen && server.lock().unwrap()[0].msgs[2].flagged
        );
        let two = Change {
            add: vec!["Sent".into(), "Other".into()],
            ..Change::default()
        };
        assert!(matches!(
            b.modify(&key, &two).await,
            Err(Error::Unsupported(_))
        ));
        // Taking it out of the inbox with no Archive folder to go to.
        let archive = Change {
            remove: vec!["INBOX".into()],
            ..Change::default()
        };
        assert!(matches!(
            b.modify(&key, &archive).await,
            Err(Error::Unsupported(_))
        ));
        let go = Change {
            add: vec!["Sent".into()],
            remove: vec!["INBOX".into()],
            ..Change::default()
        };
        b.modify(&key, &go).await.unwrap();
        assert_eq!(server.lock().unwrap()[0].msgs.len(), 2);
        assert_eq!(server.lock().unwrap()[1].msgs.len(), 2);
    }

    #[tokio::test]
    async fn it_never_puts_a_folder_from_outside_in_a_command() {
        let (port, _, log) = serve(two_folders()).await;
        let b = backend(port);
        let key = MessageKey {
            account: crate::account_id("me@example.com"),
            id: "1:1:INBOX".into(),
        };
        let evil = Change {
            add: vec!["Sent\r\nA1 DELETE INBOX".into()],
            remove: vec!["INBOX".into()],
            ..Change::default()
        };
        assert!(b.modify(&key, &evil).await.is_err());
        assert!(log.lock().unwrap().iter().all(|c| !c.contains("DELETE")));
    }

    #[tokio::test]
    async fn searching_quotes_the_text_and_ignores_what_it_cannot_send() {
        let (port, _, log) = serve(two_folders()).await;
        let b = backend(port);
        let found = b.search("dos", 10).await.unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].subject.as_deref(), Some("dos"));
        assert!(
            b.search("a\" ALL", 10).await.unwrap().is_empty()
                || log.lock().unwrap().iter().any(|c| c.contains("\\\""))
        );
        assert!(b.search("canción", 10).await.unwrap().is_empty());
    }

    #[test]
    fn conditions_become_a_search_of_each_folder() {
        let folder = |name: &str, role| Folder {
            raw: name.into(),
            name: name.into(),
            role,
            synced: true,
        };
        let inbox = folder("INBOX", Some(MailboxRole::Inbox));
        let junk = folder("Junk", Some(MailboxRole::Junk));
        let trips = folder("Viajes Ñ", None);
        let of = |q: &str, f: &Folder| criteria(&Query::parse(q), f);
        for (query, sent) in [
            ("uno dos", r#"TEXT "uno" TEXT "dos""#),
            (
                "from: ana to:b since:2026-03 before:2026-03-15",
                r#"FROM "ana" OR TO "b" CC "b" SINCE 1-Mar-2026 BEFORE 15-Mar-2026"#,
            ),
            (
                "is:read OR is:starred OR subject:x",
                r#"OR (OR (SEEN) (FLAGGED)) (SUBJECT "x")"#,
            ),
            ("in:inbox", "ALL"),
            // What the server cannot look for is left out.
            ("has:attachment OR is:flagged OR año OR is:unread", "UNSEEN"),
            ("from:a\\b", r#"FROM "a\\b""#),
        ] {
            assert_eq!(of(query, &inbox).as_deref(), Some(sent), "{query}");
        }
        assert_eq!(of("in:spam", &inbox), None);
        assert_eq!(of("has:attachment", &inbox), None);
        assert_eq!(of("uno", &junk), None);
        assert_eq!(of("in:spam uno", &junk).unwrap(), r#"TEXT "uno""#);
        assert_eq!(of("in:\"viajes ñ\"", &trips).unwrap(), "ALL");
    }

    #[tokio::test]
    async fn a_wrong_password_is_invalid_credentials() {
        struct Wrong;
        impl Authenticator for Wrong {
            async fn access_token(&self, _: &AccountId) -> Result<Secret> {
                Ok(Secret::new("otra"))
            }
        }
        let (port, _, _) = serve(two_folders()).await;
        let settings = backend(port).settings;
        let mut b = ImapBackend::new(Wrong, crate::account_id("me@example.com"), settings).unwrap();
        b.plain_port = Some(port);
        assert!(matches!(
            b.list_mailboxes().await,
            Err(Error::InvalidCredentials)
        ));
    }

    #[test]
    fn a_draft_keeps_its_message_id() {
        let built = b"Date: x\r\nMessage-ID: <old@x>\r\nSubject: s\r\n\r\ncuerpo\r\n";
        let out = String::from_utf8(with_id(built, "nuevo@x")).unwrap();
        assert!(out.contains("Message-ID: <nuevo@x>\r\n") && !out.contains("old@x"));
        assert!(out.ends_with("\r\n\r\ncuerpo\r\n"));
        assert!(
            draft_id("a\"b").is_err() && draft_id("a b").is_err() && draft_id("ok@x.y").is_ok()
        );
    }
}
