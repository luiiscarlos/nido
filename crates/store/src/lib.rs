//! Adaptador de almacenamiento: SQLite cifrado con SQLCipher. Implementa `MessageStore`.
//!
//! La clave (256 bits, en hexadecimal) la entrega quien abre la base; la guarda `auth` en el
//! almacén de credenciales del sistema. Los tokens nunca se guardan aquí.

use std::path::Path;
use std::sync::Mutex;

use nido_domain::error::{Error, Result};
use nido_domain::model::{
    Account, AccountId, Address, AttachmentInfo, Change, ContactPhoto, Flags, Listing, Mailbox,
    MailboxRole, MessageBody, MessageHeader, MessageKey, Scope, Secret, SignatureImage,
    SmartMailbox, SortBy, StoredMessage, SyncCursor, SyncPage, ThreadSummary, Timestamp,
};
use nido_domain::ports::{Contacts, FlaggedThreads, MessageStore, Mutes, PhotoStore, Preferences};
use nido_domain::query::{Day, Place, Query, State, Term};
use rusqlite::functions::FunctionFlags;
use rusqlite::types::Value;
use rusqlite::{Connection, OptionalExtension, Row, params};

mod outbox;
mod signatures;

/// Migraciones en orden; `PRAGMA user_version` guarda cuántas se han aplicado.
const MIGRATIONS: &[&str] = &[
    include_str!("../migrations/0001_inicial.sql"),
    include_str!("../migrations/0002_search.sql"),
    include_str!("../migrations/0003_threads.sql"),
    include_str!("../migrations/0004_pinned_preferences.sql"),
    include_str!("../migrations/0005_bodies.sql"),
    include_str!("../migrations/0006_sender_name.sql"),
    include_str!("../migrations/0007_search_rowid.sql"),
    include_str!("../migrations/0008_outbox.sql"),
    include_str!("../migrations/0009_muted.sql"),
    include_str!("../migrations/0010_reply_to.sql"),
    include_str!("../migrations/0011_signatures.sql"),
    include_str!("../migrations/0012_signature_images.sql"),
    include_str!("../migrations/0013_signature_templates.sql"),
    include_str!("../migrations/0014_outbox_date.sql"),
    include_str!("../migrations/0015_mailbox_color.sql"),
    include_str!("../migrations/0016_flagged_threads.sql"),
    include_str!("../migrations/0017_contact_photos.sql"),
    include_str!("../migrations/0018_verified_sender.sql"),
];

/// Largest body (text plus HTML, in bytes) that is kept; bigger ones are fetched every time.
const MAX_BODY: usize = 2 << 20;
/// Most attachments listed per message.
const MAX_ATTACHMENTS: usize = 200;
/// Longest attachment name and media type that are kept, in characters.
const MAX_NAME: usize = 255;
const MAX_TYPE: usize = 100;
/// Most characters of a body that go into the search index.
const MAX_INDEXED: usize = 100_000;
/// Most conversations that can be pinned per account, so the pinned list always fits one page.
const MAX_PINNED: i64 = 100;
/// Most rows one local query returns.
const MAX_PAGE: usize = 200;

pub struct Store {
    conn: Mutex<Connection>,
}

/// No copia el error original: puede citar SQL o nombres de columnas.
fn db_error(e: rusqlite::Error) -> Error {
    let code = e.sqlite_error_code();
    Error::Storage(format!("database failure ({code:?})"))
}

impl Store {
    /// Abre (o crea) la base cifrada en `path`. Falla si la clave no es la de la base.
    pub fn open(path: &Path, key: &Secret) -> Result<Self> {
        Self::init(connect(path).map_err(db_error)?, key)
    }

    fn init(mut conn: Connection, key: &Secret) -> Result<Self> {
        let hex = key.expose();
        // La clave se interpola en el PRAGMA: solo se admite hexadecimal de 256 bits.
        if hex.len() != 64 || !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(Error::Storage("invalid database key".into()));
        }
        conn.execute_batch(&format!("PRAGMA key = \"x'{hex}'\";"))
            .map_err(db_error)?;
        // Con clave incorrecta, la primera lectura falla.
        conn.execute_batch("PRAGMA foreign_keys = ON; PRAGMA temp_store = MEMORY;")
            .and_then(|()| conn.query_row("SELECT count(*) FROM sqlite_master", [], |_| Ok(())))
            .map_err(|_| Error::Storage("cannot open the database (wrong key?)".into()))?;
        conn.create_scalar_function(
            "subject_key",
            1,
            FunctionFlags::SQLITE_UTF8 | FunctionFlags::SQLITE_DETERMINISTIC,
            |ctx| {
                Ok(subject_key(
                    &ctx.get::<Option<String>>(0)?.unwrap_or_default(),
                ))
            },
        )
        .map_err(db_error)?;
        migrate(&mut conn)?;
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    fn conn(&self) -> Result<std::sync::MutexGuard<'_, Connection>> {
        self.conn
            .lock()
            .map_err(|_| Error::Storage("the database was left in an inconsistent state".into()))
    }
}

/// SQLCipher gets ready with the first connection, and another one opened meanwhile fails: the first
/// goes alone.
fn connect(path: &Path) -> rusqlite::Result<Connection> {
    static READY: std::sync::Once = std::sync::Once::new();
    READY.call_once(|| drop(Connection::open_in_memory()));
    Connection::open(path)
}

fn migrate(conn: &mut Connection) -> Result<()> {
    let done: i64 = conn
        .query_row("PRAGMA user_version", [], |r| r.get(0))
        .map_err(db_error)?;
    let done = usize::try_from(done).unwrap_or(usize::MAX);
    if done > MIGRATIONS.len() {
        return Err(Error::Storage(
            "the database is from a newer version of Nido".into(),
        ));
    }
    for (i, sql) in MIGRATIONS.iter().enumerate().skip(done) {
        let tx = conn.transaction().map_err(db_error)?;
        tx.execute_batch(sql).map_err(db_error)?;
        tx.pragma_update(None, "user_version", i as i64 + 1)
            .map_err(db_error)?;
        tx.commit().map_err(db_error)?;
    }
    Ok(())
}

fn role_to_str(role: MailboxRole) -> &'static str {
    match role {
        MailboxRole::Inbox => "inbox",
        MailboxRole::Sent => "sent",
        MailboxRole::Drafts => "drafts",
        MailboxRole::Trash => "trash",
        MailboxRole::Junk => "junk",
        MailboxRole::Archive => "archive",
        MailboxRole::All => "all",
    }
}

fn role_from_str(s: &str) -> Option<MailboxRole> {
    Some(match s {
        "inbox" => MailboxRole::Inbox,
        "sent" => MailboxRole::Sent,
        "drafts" => MailboxRole::Drafts,
        "trash" => MailboxRole::Trash,
        "junk" => MailboxRole::Junk,
        "archive" => MailboxRole::Archive,
        "all" => MailboxRole::All,
        _ => return None,
    })
}

fn address_json(a: &Address) -> serde_json::Value {
    serde_json::json!([a.name, a.email])
}

fn address_from_json(v: &serde_json::Value) -> Option<Address> {
    let [name, email] = v.as_array()?.as_slice() else {
        return None;
    };
    Some(Address {
        name: name.as_str().map(String::from),
        email: email.as_str()?.to_owned(),
    })
}

/// Names and addresses as plain text, for the search index.
fn address_text<'a>(list: impl IntoIterator<Item = &'a Address>) -> String {
    let parts: Vec<_> = list
        .into_iter()
        .map(|a| format!("{} {}", a.name.as_deref().unwrap_or(""), a.email))
        .collect();
    parts.join(" ")
}

/// The longest search taken, in characters. It also bounds the SQL made from it.
const MAX_QUERY: usize = 500;

/// One word or phrase as an FTS5 query: quoted, so no operator or syntax from the input gets
/// through, and by prefix. `None` if it has nothing searchable.
fn fts_term(text: &str) -> Option<String> {
    text.chars()
        .any(char::is_alphanumeric)
        .then(|| format!("\"{}\"*", text.replace('"', "")))
}

/// The condition on the messages (`m`) that meet every one of `terms`, and its arguments. `None`
/// if there is nothing in them to look for.
fn group_clause(terms: &[Term]) -> Option<(String, Vec<Value>)> {
    // The start of a day here, in seconds.
    const DAY: &str = "CAST(strftime('%s', ?, 'utc') AS INTEGER)";
    let date = |d: &Day| {
        Value::Text(format!(
            "{:04}-{:02}-{:02} 00:00:00",
            d.year, d.month, d.day
        ))
    };
    let mut matches = vec![];
    let mut sql = vec![];
    let mut args = vec![];
    let mut hidden = vec!["trash", "junk"];
    for term in terms {
        match term {
            Term::Text(t) => matches.extend(fts_term(t)),
            Term::From(t) => matches.extend(fts_term(t).map(|t| format!("sender : {t}"))),
            Term::To(t) => matches.extend(fts_term(t).map(|t| format!("recipients : {t}"))),
            Term::Subject(t) => matches.extend(fts_term(t).map(|t| format!("subject : {t}"))),
            Term::Before(day) => {
                sql.push(format!("m.date < {DAY}"));
                args.push(date(day));
            }
            Term::Since(day) => {
                sql.push(format!("m.date >= {DAY}"));
                args.push(date(day));
            }
            Term::In(place) => {
                let (column, value) = match place {
                    Place::Role(role) => {
                        let role = role_to_str(*role);
                        hidden.retain(|h| *h != role);
                        ("b.role = ?", role.to_owned())
                    }
                    // shortcut: outside ASCII, the case of the name counts.
                    Place::Named(name) => ("b.name = ? COLLATE NOCASE", name.clone()),
                };
                sql.push(format!("EXISTS ({IN_MAILBOX} AND {column})"));
                args.push(Value::Text(value));
            }
            Term::Is(state) => sql.push(
                match state {
                    State::Read => "m.seen = 1",
                    State::Unread => "m.seen = 0",
                    State::Starred => "m.flagged = 1",
                    State::Flagged => {
                        "EXISTS (SELECT 1 FROM flagged_threads ft WHERE ft.account = m.account
                         AND ft.thread = COALESCE(m.thread_id, m.id))"
                    }
                }
                .into(),
            ),
            Term::HasAttachment => sql.push(
                "EXISTS (SELECT 1 FROM attachments fa
                 WHERE fa.account = m.account AND fa.message = m.id)"
                    .into(),
            ),
        }
    }
    if !matches.is_empty() {
        sql.push(
            "m.rowid IN (SELECT rowid FROM message_search WHERE message_search MATCH ?)".into(),
        );
        args.push(Value::Text(matches.join(" AND ")));
    }
    if sql.is_empty() {
        return None;
    }
    for role in hidden {
        sql.push(format!("NOT EXISTS ({IN_MAILBOX} AND b.role = '{role}')"));
    }
    Some((format!("({})", sql.join(" AND ")), args))
}

const IN_MAILBOX: &str = "SELECT 1 FROM message_mailboxes mm
    JOIN mailboxes b ON b.account = mm.account AND b.id = mm.mailbox
    WHERE mm.account = m.account AND mm.message = m.id";

fn corrupt() -> Error {
    Error::Storage("unexpected format in the local data".into())
}

fn parse_addresses(text: &str) -> Result<Vec<Address>> {
    let v: Vec<serde_json::Value> = serde_json::from_str(text).map_err(|_| corrupt())?;
    v.iter()
        .map(|a| address_from_json(a).ok_or_else(corrupt))
        .collect()
}

fn header_from_row(
    account: &AccountId,
    row: &Row<'_>,
) -> rusqlite::Result<(MessageHeader, [String; 5])> {
    // Los JSON se devuelven en bruto y se interpretan fuera, para poder usar `Error` propio.
    let header = MessageHeader {
        verified: row.get("verified")?,
        key: MessageKey {
            account: account.clone(),
            id: row.get("id")?,
        },
        mailboxes: vec![],
        message_id: row.get("message_id")?,
        references: vec![],
        subject: row.get("subject")?,
        from: None,
        reply_to: None,
        to: vec![],
        cc: vec![],
        date: row.get("date")?,
        thread_id: row.get("thread_id")?,
        snippet: row.get("snippet")?,
        size: row
            .get::<_, Option<i64>>("size")?
            .and_then(|n| u64::try_from(n).ok()),
        flags: Flags {
            seen: row.get("seen")?,
            answered: row.get("answered")?,
            flagged: row.get("flagged")?,
            draft: row.get("draft")?,
        },
    };
    let json = [
        row.get::<_, String>("refs")?,
        row.get::<_, Option<String>>("sender")?.unwrap_or_default(),
        row.get("to_list")?,
        row.get("cc_list")?,
        row.get::<_, Option<String>>("reply_to")?
            .unwrap_or_default(),
    ];
    Ok((header, json))
}

impl MessageStore for Store {
    fn save_account(&self, account: &Account) -> Result<()> {
        self.conn()?
            .execute(
                "INSERT INTO accounts (id, email, provider) VALUES (?1, ?2, ?3)
                 ON CONFLICT(id) DO UPDATE SET email = ?2, provider = ?3",
                params![account.id.0, account.email, account.provider],
            )
            .map_err(db_error)?;
        Ok(())
    }

    fn accounts(&self) -> Result<Vec<Account>> {
        let conn = self.conn()?;
        let mut stmt = conn
            .prepare("SELECT id, email, provider FROM accounts ORDER BY email")
            .map_err(db_error)?;
        stmt.query_map([], |r| {
            Ok(Account {
                id: AccountId(r.get(0)?),
                email: r.get(1)?,
                provider: r.get(2)?,
            })
        })
        .and_then(Iterator::collect)
        .map_err(db_error)
    }

    fn save_mailboxes(&self, account: &AccountId, mailboxes: &[Mailbox]) -> Result<()> {
        let mut conn = self.conn()?;
        let tx = conn.transaction().map_err(db_error)?;
        tx.execute("DELETE FROM mailboxes WHERE account = ?1", [&account.0])
            .map_err(db_error)?;
        for m in mailboxes {
            tx.execute(
                "INSERT INTO mailboxes (account, id, name, role, color) VALUES (?1, ?2, ?3, ?4, ?5)",
                params![account.0, m.id, m.name, m.role.map(role_to_str), m.color],
            )
            .map_err(db_error)?;
        }
        tx.commit().map_err(db_error)
    }

    fn mailboxes(&self, account: &AccountId) -> Result<Vec<Mailbox>> {
        let conn = self.conn()?;
        let mut stmt = conn
            .prepare("SELECT id, name, role, color FROM mailboxes WHERE account = ?1 ORDER BY name")
            .map_err(db_error)?;
        stmt.query_map([&account.0], |r| {
            Ok(Mailbox {
                id: r.get(0)?,
                name: r.get(1)?,
                role: r
                    .get::<_, Option<String>>(2)?
                    .as_deref()
                    .and_then(role_from_str),
                color: r.get(3)?,
            })
        })
        .and_then(Iterator::collect)
        .map_err(db_error)
    }

    fn apply_page(&self, account: &AccountId, page: &SyncPage) -> Result<()> {
        if page.changed.iter().any(|h| &h.key.account != account)
            || page.removed.iter().any(|k| &k.account != account)
        {
            return Err(Error::Storage(
                "the page has messages of another account".into(),
            ));
        }
        let mut conn = self.conn()?;
        let tx = conn.transaction().map_err(db_error)?;
        for h in &page.changed {
            let json = |list: &[Address]| {
                serde_json::Value::Array(list.iter().map(address_json).collect()).to_string()
            };
            let row: i64 = tx
                .query_row(
                    "INSERT INTO messages (account, id, message_id, refs, subject, sender, to_list,
                    cc_list, date, seen, answered, flagged, draft, thread_id, snippet, size,
                    reply_to, verified)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)
                 ON CONFLICT(account, id) DO UPDATE SET
                    message_id = ?3, refs = ?4, subject = ?5, sender = ?6, to_list = ?7,
                    cc_list = ?8, date = ?9, seen = ?10, answered = ?11, flagged = ?12, draft = ?13,
                    thread_id = ?14, snippet = ?15, size = ?16, reply_to = ?17, verified = ?18
                 RETURNING rowid",
                    params![
                        account.0,
                        h.key.id,
                        h.message_id,
                        serde_json::json!(h.references).to_string(),
                        h.subject,
                        h.from.as_ref().map(|a| address_json(a).to_string()),
                        json(&h.to),
                        json(&h.cc),
                        h.date,
                        h.flags.seen,
                        h.flags.answered,
                        h.flags.flagged,
                        h.flags.draft,
                        h.thread_id,
                        h.snippet,
                        h.size.and_then(|n| i64::try_from(n).ok()),
                        h.reply_to.as_deref().map(json),
                        h.verified,
                    ],
                    |r| r.get(0),
                )
                .map_err(db_error)?;
            tx.execute("DELETE FROM message_search WHERE rowid = ?1", [row])
                .map_err(db_error)?;
            tx.execute(
                "INSERT INTO message_search (rowid, subject, sender, recipients, body)
                 VALUES (?6, ?3, ?4, ?5,
                         COALESCE((SELECT indexed FROM bodies WHERE account = ?1 AND id = ?2), ''))",
                params![
                    account.0,
                    h.key.id,
                    h.subject.as_deref().unwrap_or(""),
                    address_text(&h.from),
                    address_text(h.to.iter().chain(&h.cc)),
                    row,
                ],
            )
            .map_err(db_error)?;
            tx.execute(
                "DELETE FROM message_mailboxes WHERE account = ?1 AND message = ?2",
                params![account.0, h.key.id],
            )
            .map_err(db_error)?;
            for mailbox in &h.mailboxes {
                tx.execute(
                    "INSERT OR IGNORE INTO message_mailboxes (account, message, mailbox)
                     VALUES (?1, ?2, ?3)",
                    params![account.0, h.key.id, mailbox],
                )
                .map_err(db_error)?;
            }
        }
        for k in &page.removed {
            tx.execute(
                "DELETE FROM messages WHERE account = ?1 AND id = ?2",
                params![account.0, k.id],
            )
            .map_err(db_error)?;
        }
        tx.execute(
            "INSERT INTO sync_state (account, cursor) VALUES (?1, ?2)
             ON CONFLICT(account) DO UPDATE SET cursor = ?2",
            params![account.0, page.cursor.0],
        )
        .map_err(db_error)?;
        tx.commit().map_err(db_error)
    }

    fn cursor(&self, account: &AccountId) -> Result<Option<SyncCursor>> {
        self.conn()?
            .query_row(
                "SELECT cursor FROM sync_state WHERE account = ?1",
                [&account.0],
                |r| r.get(0).map(SyncCursor),
            )
            .optional()
            .map_err(db_error)
    }

    fn message_ids(&self, account: &AccountId) -> Result<Vec<String>> {
        let conn = self.conn()?;
        let mut stmt = conn
            .prepare("SELECT id FROM messages WHERE account = ?1")
            .map_err(db_error)?;
        stmt.query_map([&account.0], |r| r.get(0))
            .and_then(Iterator::collect)
            .map_err(db_error)
    }

    fn headers(
        &self,
        account: &AccountId,
        mailbox: &str,
        limit: usize,
        offset: usize,
    ) -> Result<Vec<MessageHeader>> {
        self.query(
            account,
            "SELECT m.* FROM messages m
             JOIN message_mailboxes mm ON mm.account = m.account AND mm.message = m.id
             WHERE m.account = ?1 AND mm.mailbox = ?2
             ORDER BY m.date DESC, m.id
             LIMIT ?3 OFFSET ?4",
            params![account.0, mailbox, page_size(limit), skip(offset)],
        )
    }

    fn threads(
        &self,
        scope: &Scope,
        listing: &Listing,
        limit: usize,
        offset: usize,
    ) -> Result<Vec<ThreadSummary>> {
        thread_page(&*self.conn()?, scope, listing, Pins::Without, limit, offset)
    }

    fn pinned_threads(&self, scope: &Scope, listing: &Listing) -> Result<Vec<ThreadSummary>> {
        thread_page(&*self.conn()?, scope, listing, Pins::Only, MAX_PAGE, 0)
    }

    fn set_pinned(&self, account: &AccountId, thread: &str, pinned: bool) -> Result<()> {
        check_thread(thread)?;
        let sql = if pinned {
            "INSERT OR IGNORE INTO pinned_threads (account, thread) VALUES (?1, ?2)"
        } else {
            "DELETE FROM pinned_threads WHERE account = ?1 AND thread = ?2"
        };
        let conn = self.conn()?;
        if pinned {
            let n: i64 = conn
                .query_row(
                    "SELECT count(*) FROM pinned_threads WHERE account = ?1",
                    [&account.0],
                    |r| r.get(0),
                )
                .map_err(db_error)?;
            let already = conn
                .query_row(
                    "SELECT 1 FROM pinned_threads WHERE account = ?1 AND thread = ?2",
                    params![account.0, thread],
                    |_| Ok(()),
                )
                .optional()
                .map_err(db_error)?
                .is_some();
            if n >= MAX_PINNED && !already {
                return Err(Error::Storage("too many pinned conversations".into()));
            }
        }
        // A pin for an account that does not exist violates the foreign key and fails.
        conn.execute(sql, params![account.0, thread])
            .map(drop)
            .map_err(db_error)
    }

    fn unread_count(&self, scope: &Scope) -> Result<usize> {
        let conn = self.conn()?;
        let (from, args, within) = scope_sql(&conn, scope)?;
        let sql = format!(
            "SELECT COUNT(*) FROM (
                 SELECT DISTINCT m.account, COALESCE(m.thread_id, m.id)
                 FROM messages m {from} AND m.seen = 0 {})",
            within_clause(within)
        );
        count(&conn, &sql, args)
    }

    fn message_count(&self, scope: &Scope, listing: &Listing) -> Result<usize> {
        let conn = self.conn()?;
        let (from, args, within) = scope_sql(&conn, scope)?;
        // Distinct: a message may be in two mailboxes of the same role.
        let sql = format!(
            "SELECT COUNT(*) FROM (SELECT DISTINCT m.account, m.id FROM messages m {from} {} {})",
            filter_clause(listing),
            within_clause(within)
        );
        count(&conn, &sql, args)
    }

    fn header(&self, key: &MessageKey) -> Result<Option<MessageHeader>> {
        Ok(load(
            &*self.conn()?,
            &key.account,
            "SELECT m.* FROM messages m WHERE m.account = ?1 AND m.id = ?2",
            params![key.account.0, key.id],
        )?
        .pop())
    }

    fn body(&self, key: &MessageKey) -> Result<Option<StoredMessage>> {
        let Some(header) = self.header(key)? else {
            return Ok(None);
        };
        let conn = self.conn()?;
        let body = conn
            .query_row(
                "SELECT text, html FROM bodies WHERE account = ?1 AND id = ?2",
                params![key.account.0, key.id],
                |r| {
                    Ok(MessageBody {
                        text: r.get(0)?,
                        html: r.get(1)?,
                    })
                },
            )
            .optional()
            .map_err(db_error)?;
        let Some(body) = body else {
            return Ok(None);
        };
        let attachments = conn
            .prepare(
                "SELECT filename, content_type, size FROM attachments
                 WHERE account = ?1 AND message = ?2 ORDER BY position",
            )
            .and_then(|mut stmt| {
                stmt.query_map(params![key.account.0, key.id], |r| {
                    Ok(AttachmentInfo {
                        filename: r.get(0)?,
                        content_type: r.get(1)?,
                        size: usize::try_from(r.get::<_, i64>(2)?).unwrap_or(0),
                    })
                })
                .and_then(Iterator::collect)
            })
            .map_err(db_error)?;
        Ok(Some(StoredMessage {
            header,
            body,
            attachments,
        }))
    }

    fn body_start(&self, key: &MessageKey, chars: usize) -> Result<Option<String>> {
        self.conn()?
            .query_row(
                "SELECT substr(indexed, 1, ?3) FROM bodies WHERE account = ?1 AND id = ?2",
                params![
                    key.account.0,
                    key.id,
                    i64::try_from(chars).unwrap_or(i64::MAX)
                ],
                |r| r.get(0),
            )
            .optional()
            .map_err(db_error)
    }

    fn save_body(
        &self,
        key: &MessageKey,
        body: &MessageBody,
        attachments: &[AttachmentInfo],
    ) -> Result<bool> {
        let size =
            body.text.as_ref().map_or(0, String::len) + body.html.as_ref().map_or(0, String::len);
        if size > MAX_BODY || attachments.len() > MAX_ATTACHMENTS {
            return Ok(false);
        }
        let mut conn = self.conn()?;
        let tx = conn.transaction().map_err(db_error)?;
        if !exists(&tx, key)? {
            return Ok(false);
        }
        let indexed = search_text(body);
        tx.execute(
            "INSERT INTO bodies (account, id, text, html, indexed) VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(account, id) DO UPDATE SET text = ?3, html = ?4, indexed = ?5",
            params![key.account.0, key.id, body.text, body.html, indexed],
        )
        .map_err(db_error)?;
        tx.execute(
            "UPDATE message_search SET body = ?3
             WHERE rowid = (SELECT rowid FROM messages WHERE account = ?1 AND id = ?2)",
            params![key.account.0, key.id, indexed],
        )
        .map_err(db_error)?;
        tx.execute(
            "DELETE FROM attachments WHERE account = ?1 AND message = ?2",
            params![key.account.0, key.id],
        )
        .map_err(db_error)?;
        for (position, a) in attachments.iter().enumerate() {
            tx.execute(
                "INSERT INTO attachments (account, message, position, filename, content_type, size)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    key.account.0,
                    key.id,
                    position as i64,
                    a.filename.as_deref().map(|n| clip(n, MAX_NAME)),
                    clip(&a.content_type, MAX_TYPE),
                    i64::try_from(a.size).unwrap_or(i64::MAX)
                ],
            )
            .map_err(db_error)?;
        }
        tx.commit().map_err(db_error)?;
        Ok(true)
    }

    fn uncached(
        &self,
        account: &AccountId,
        since: Timestamp,
        max_size: u64,
        limit: usize,
    ) -> Result<Vec<MessageKey>> {
        let conn = self.conn()?;
        let sql = format!(
            "SELECT m.id FROM messages m
             WHERE m.account = ?1 AND m.date >= ?2 AND m.size IS NOT NULL AND m.size <= ?3
               AND NOT EXISTS (SELECT 1 FROM bodies b WHERE b.account = m.account AND b.id = m.id)
               {}
             ORDER BY m.date DESC, m.id LIMIT ?4",
            NOT_HIDDEN
        );
        conn.prepare(&sql)
            .and_then(|mut stmt| {
                stmt.query_map(
                    params![
                        account.0,
                        since,
                        i64::try_from(max_size).unwrap_or(i64::MAX),
                        page_size(limit)
                    ],
                    |r| {
                        Ok(MessageKey {
                            account: account.clone(),
                            id: r.get(0)?,
                        })
                    },
                )
                .and_then(Iterator::collect)
            })
            .map_err(db_error)
    }

    fn thread(
        &self,
        account: &AccountId,
        id: &str,
        within: Option<MailboxRole>,
    ) -> Result<Vec<MessageHeader>> {
        load_thread(&*self.conn()?, account, id, &within_clause(within))
    }

    fn unread_counts(&self, account: &AccountId) -> Result<Vec<(String, usize)>> {
        let conn = self.conn()?;
        let mut stmt = conn
            .prepare(&format!(
                "SELECT mm.mailbox, COUNT(DISTINCT COALESCE(m.thread_id, m.id)) FROM messages m
                 JOIN message_mailboxes mm ON mm.account = m.account AND mm.message = m.id
                 LEFT JOIN mailboxes b ON b.account = mm.account AND b.id = mm.mailbox
                 WHERE m.account = ?1 AND m.seen = 0
                   AND (COALESCE(b.role, '') IN ('trash', 'junk') OR 1 {})
                 GROUP BY mm.mailbox ORDER BY mm.mailbox",
                NOT_HIDDEN
            ))
            .map_err(db_error)?;
        stmt.query_map([&account.0], |r| {
            Ok((r.get(0)?, r.get::<_, i64>(1)? as usize))
        })
        .and_then(Iterator::collect)
        .map_err(db_error)
    }

    fn apply_change(&self, key: &MessageKey, change: &Change) -> Result<()> {
        let mut conn = self.conn()?;
        let tx = conn.transaction().map_err(db_error)?;
        if !exists(&tx, key)? {
            return Ok(());
        }
        for (column, value) in [("seen", change.seen), ("flagged", change.flagged)] {
            if let Some(value) = value {
                // `column` comes from the constant above, never from the caller.
                tx.execute(
                    &format!("UPDATE messages SET {column} = ?3 WHERE account = ?1 AND id = ?2"),
                    params![key.account.0, key.id, value],
                )
                .map_err(db_error)?;
            }
        }
        for mailbox in &change.remove {
            tx.execute(
                "DELETE FROM message_mailboxes WHERE account = ?1 AND message = ?2 AND mailbox = ?3",
                params![key.account.0, key.id, mailbox],
            )
            .map_err(db_error)?;
        }
        for mailbox in &change.add {
            tx.execute(
                "INSERT OR IGNORE INTO message_mailboxes (account, message, mailbox) VALUES (?1, ?2, ?3)",
                params![key.account.0, key.id, mailbox],
            )
            .map_err(db_error)?;
        }
        tx.commit().map_err(db_error)
    }

    fn apply_trash(&self, key: &MessageKey, trash_mailbox: &str) -> Result<()> {
        let mut conn = self.conn()?;
        let tx = conn.transaction().map_err(db_error)?;
        if !exists(&tx, key)? {
            return Ok(());
        }
        tx.execute(
            "DELETE FROM message_mailboxes WHERE account = ?1 AND message = ?2",
            params![key.account.0, key.id],
        )
        .map_err(db_error)?;
        tx.execute(
            "INSERT INTO message_mailboxes (account, message, mailbox) VALUES (?1, ?2, ?3)",
            params![key.account.0, key.id, trash_mailbox],
        )
        .map_err(db_error)?;
        tx.commit().map_err(db_error)
    }

    fn search(&self, account: &AccountId, query: &str, limit: usize) -> Result<Vec<MessageHeader>> {
        if query.chars().count() > MAX_QUERY {
            return Err(Error::Storage("the search is too long".into()));
        }
        let groups = Query::parse(query).any;
        let (any, args): (Vec<_>, Vec<_>) = groups.iter().filter_map(|g| group_clause(g)).unzip();
        if any.is_empty() {
            return Ok(vec![]);
        }
        let mut all = vec![Value::Text(account.0.clone())];
        all.extend(args.into_iter().flatten());
        all.push(Value::Integer(page_size(limit)));
        self.query(
            account,
            &format!(
                "SELECT m.* FROM messages m WHERE m.account = ? AND ({})
                 ORDER BY m.date DESC, m.id LIMIT ?",
                any.join(" OR ")
            ),
            rusqlite::params_from_iter(all),
        )
    }
}

impl PhotoStore for Store {
    fn photo_sources(&self, account: &AccountId) -> Result<Vec<ContactPhoto>> {
        let conn = self.conn()?;
        let mut stmt = conn
            .prepare("SELECT email, url FROM contact_photos WHERE account = ?1")
            .map_err(db_error)?;
        let rows = stmt
            .query_map([&account.0], |r| {
                Ok(ContactPhoto {
                    email: r.get(0)?,
                    url: r.get(1)?,
                })
            })
            .map_err(db_error)?;
        rows.collect::<std::result::Result<_, _>>()
            .map_err(db_error)
    }

    fn save_photo(
        &self,
        account: &AccountId,
        photo: &ContactPhoto,
        image: &SignatureImage,
    ) -> Result<()> {
        self.conn()?
            .execute(
                "INSERT OR REPLACE INTO contact_photos (account, email, url, image_type, image)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![
                    account.0,
                    photo.email,
                    photo.url,
                    image.content_type,
                    image.data
                ],
            )
            .map(drop)
            .map_err(db_error)
    }

    fn remove_photo(&self, account: &AccountId, email: &str) -> Result<()> {
        self.conn()?
            .execute(
                "DELETE FROM contact_photos WHERE account = ?1 AND email = ?2",
                params![account.0, email],
            )
            .map(drop)
            .map_err(db_error)
    }

    fn photo(&self, account: &AccountId, email: &str) -> Result<Option<SignatureImage>> {
        self.conn()?
            .query_row(
                "SELECT image_type, image FROM contact_photos WHERE account = ?1 AND email = ?2",
                params![account.0, email.to_lowercase()],
                |r| {
                    Ok(SignatureImage {
                        content_type: r.get(0)?,
                        data: r.get(1)?,
                    })
                },
            )
            .optional()
            .map_err(db_error)
    }

    fn remove_photos(&self) -> Result<()> {
        self.conn()?
            .execute("DELETE FROM contact_photos", [])
            .map(drop)
            .map_err(db_error)
    }
}

impl Store {
    /// The name that goes with the address on the mail `account` sends, if it has one.
    pub fn sender_name(&self, account: &AccountId) -> Result<Option<String>> {
        self.conn()?
            .query_row(
                "SELECT sender_name FROM accounts WHERE id = ?1",
                [&account.0],
                |r| r.get(0),
            )
            .map_err(db_error)
    }

    pub fn set_sender_name(&self, account: &AccountId, name: Option<&str>) -> Result<()> {
        self.conn()?
            .execute(
                "UPDATE accounts SET sender_name = ?2 WHERE id = ?1",
                params![account.0, name],
            )
            .map(drop)
            .map_err(db_error)
    }

    /// How many messages are kept of each account, by account. For showing a download advance.
    pub fn message_counts(&self) -> Result<Vec<(AccountId, usize)>> {
        let conn = self.conn()?;
        let mut stmt = conn
            .prepare("SELECT account, COUNT(*) FROM messages GROUP BY account")
            .map_err(db_error)?;
        let rows = stmt
            .query_map([], |r| {
                Ok((AccountId(r.get(0)?), r.get::<_, i64>(1)? as usize))
            })
            .map_err(db_error)?;
        rows.collect::<std::result::Result<_, _>>()
            .map_err(db_error)
    }

    /// Forgets an account and, by cascade, everything kept of it.
    pub fn remove_account(&self, account: &AccountId) -> Result<()> {
        self.conn()?
            .execute("DELETE FROM accounts WHERE id = ?1", [&account.0])
            .map(drop)
            .map_err(db_error)
    }
}

/// Most a preference value can weigh: they are small settings, not data.
const MAX_PREFERENCE: usize = 64 << 10;

impl Preferences for Store {
    fn preference(&self, key: &str) -> Result<Option<String>> {
        self.conn()?
            .query_row("SELECT value FROM preferences WHERE key = ?1", [key], |r| {
                r.get(0)
            })
            .optional()
            .map_err(db_error)
    }

    fn set_preference(&self, key: &str, value: &str) -> Result<()> {
        let valid = (1..=64).contains(&key.len())
            && key
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'));
        if !valid || value.len() > MAX_PREFERENCE {
            return Err(Error::Storage("invalid preference".into()));
        }
        self.conn()?
            .execute(
                "INSERT INTO preferences (key, value) VALUES (?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET value = ?2",
                params![key, value],
            )
            .map(drop)
            .map_err(db_error)
    }
}

impl Store {
    fn query(
        &self,
        account: &AccountId,
        sql: &str,
        params: impl rusqlite::Params,
    ) -> Result<Vec<MessageHeader>> {
        load(&*self.conn()?, account, sql, params)
    }
}

impl Contacts for Store {
    fn contacts(&self, account: &AccountId, text: &str, limit: usize) -> Result<Vec<Address>> {
        let text = text.trim();
        if text.is_empty() {
            return Ok(vec![]);
        }
        // Escaped: `%` and `_` in what was typed are not wildcards.
        let like = format!(
            "%{}%",
            text.replace('\\', "\\\\")
                .replace('%', "\\%")
                .replace('_', "\\_")
        );
        let conn = self.conn()?;
        let mut stmt = conn
            .prepare(&format!(
                "WITH seen (name, email, date) AS (
                     SELECT json_extract(a.value, '$[0]'), json_extract(a.value, '$[1]'), m.date
                     FROM messages m, json_each(m.to_list) a WHERE m.account = ?1 {NOT_HIDDEN}
                     UNION ALL
                     SELECT json_extract(a.value, '$[0]'), json_extract(a.value, '$[1]'), m.date
                     FROM messages m, json_each(m.cc_list) a WHERE m.account = ?1 {NOT_HIDDEN}
                     UNION ALL
                     SELECT json_extract(m.sender, '$[0]'), json_extract(m.sender, '$[1]'), m.date
                     FROM messages m WHERE m.account = ?1 AND m.sender IS NOT NULL {NOT_HIDDEN}
                 )
                 SELECT max(name), max(email) FROM seen
                 WHERE email IS NOT NULL AND lower(email) <> (SELECT lower(email) FROM accounts WHERE id = ?1)
                   AND (email LIKE ?2 ESCAPE '\\' OR name LIKE ?2 ESCAPE '\\')
                 GROUP BY lower(email) ORDER BY count(*) DESC, max(date) DESC, lower(email)
                 LIMIT ?3"
            ))
            .map_err(db_error)?;
        stmt.query_map(params![account.0, like, page_size(limit)], |r| {
            Ok(Address {
                name: r.get::<_, Option<String>>(0)?.filter(|n| !n.is_empty()),
                email: r.get(1)?,
            })
        })
        .and_then(Iterator::collect)
        .map_err(db_error)
    }
}

impl FlaggedThreads for Store {
    fn set_thread_flag(&self, account: &AccountId, thread: &str, on: bool) -> Result<()> {
        check_thread(thread)?;
        let sql = if on {
            "INSERT OR IGNORE INTO flagged_threads (account, thread) VALUES (?1, ?2)"
        } else {
            "DELETE FROM flagged_threads WHERE account = ?1 AND thread = ?2"
        };
        self.conn()?
            .execute(sql, params![account.0, thread])
            .map(drop)
            .map_err(db_error)
    }

    fn has_thread_flag(&self, account: &AccountId, thread: &str) -> Result<bool> {
        self.conn()?
            .query_row(
                "SELECT EXISTS (SELECT 1 FROM flagged_threads WHERE account = ?1 AND thread = ?2)",
                params![account.0, thread],
                |r| r.get(0),
            )
            .map_err(db_error)
    }
}

impl Mutes for Store {
    fn set_muted(&self, account: &AccountId, thread: &str, muted: bool) -> Result<()> {
        check_thread(thread)?;
        let sql = if muted {
            "INSERT INTO muted_threads (account, thread, settled)
             SELECT ?1, ?2, COALESCE(MAX(date), 0) FROM messages
             WHERE account = ?1 AND COALESCE(thread_id, id) = ?2
             ON CONFLICT (account, thread) DO UPDATE SET settled = excluded.settled"
        } else {
            "DELETE FROM muted_threads WHERE account = ?1 AND thread = ?2"
        };
        self.conn()?
            .execute(sql, params![account.0, thread])
            .map(drop)
            .map_err(db_error)
    }

    fn is_muted(&self, account: &AccountId, thread: &str) -> Result<bool> {
        self.conn()?
            .query_row(
                "SELECT EXISTS (SELECT 1 FROM muted_threads WHERE account = ?1 AND thread = ?2)",
                params![account.0, thread],
                |r| r.get(0),
            )
            .map_err(db_error)
    }

    fn muted_arrivals(&self, account: &AccountId) -> Result<Vec<MessageKey>> {
        let conn = self.conn()?;
        let mut stmt = conn
            .prepare(
                "SELECT DISTINCT m.id, m.date FROM muted_threads mt
                 JOIN messages m ON m.account = mt.account AND COALESCE(m.thread_id, m.id) = mt.thread
                 JOIN message_mailboxes mm ON mm.account = m.account AND mm.message = m.id
                 JOIN mailboxes b ON b.account = mm.account AND b.id = mm.mailbox
                 WHERE mt.account = ?1 AND b.role = 'inbox' AND m.date > mt.settled
                 ORDER BY m.date, m.id",
            )
            .map_err(db_error)?;
        stmt.query_map([&account.0], |r| {
            Ok(MessageKey {
                account: account.clone(),
                id: r.get(0)?,
            })
        })
        .and_then(Iterator::collect)
        .map_err(db_error)
    }

    fn settle_muted(&self, key: &MessageKey) -> Result<()> {
        self.conn()?
            .execute(
                "UPDATE muted_threads SET settled = MAX(settled, m.date)
                 FROM messages m
                 WHERE m.account = ?1 AND m.id = ?2 AND m.date IS NOT NULL
                   AND muted_threads.account = m.account
                   AND muted_threads.thread = COALESCE(m.thread_id, m.id)",
                params![key.account.0, key.id],
            )
            .map(drop)
            .map_err(db_error)
    }
}

/// A conversation id that can be kept: it comes from the window.
fn check_thread(thread: &str) -> Result<()> {
    if thread.is_empty() || thread.len() > 256 || thread.chars().any(char::is_control) {
        return Err(Error::Storage("invalid conversation".into()));
    }
    Ok(())
}

enum Pins {
    Without,
    Only,
}

/// The `FROM`/`WHERE` part that selects the messages of `scope` (as `m`), its arguments, and
/// what `within_clause` takes.
fn scope_sql(
    conn: &Connection,
    scope: &Scope,
) -> Result<(String, Vec<Value>, Option<MailboxRole>)> {
    let text = |s: &str| Value::Text(s.into());
    Ok(match scope {
        Scope::Mailbox { account, mailbox } => (
            "JOIN message_mailboxes mm ON mm.account = m.account AND mm.message = m.id
             WHERE m.account = ? AND mm.mailbox = ?"
                .into(),
            vec![text(&account.0), text(mailbox)],
            hiding_role(conn, account, mailbox)?,
        ),
        // Gmail has no archive label: archived is whatever is in none of the system mailboxes.
        Scope::Smart(SmartMailbox::Role(MailboxRole::Archive)) => (
            "WHERE m.draft = 0 AND NOT EXISTS (
                 SELECT 1 FROM message_mailboxes mm
                 JOIN mailboxes b ON b.account = mm.account AND b.id = mm.mailbox
                 WHERE mm.account = m.account AND mm.message = m.id
                   AND b.role IN ('inbox', 'sent', 'drafts', 'trash', 'junk'))"
                .into(),
            vec![],
            None,
        ),
        Scope::Smart(SmartMailbox::Role(role)) => (
            "JOIN message_mailboxes mm ON mm.account = m.account AND mm.message = m.id
             JOIN mailboxes b ON b.account = mm.account AND b.id = mm.mailbox
             WHERE b.role = ?"
                .into(),
            vec![text(role_to_str(*role))],
            Some(*role).filter(hides),
        ),
        Scope::Smart(SmartMailbox::Unread) => {
            ("WHERE m.seen = 0 AND m.draft = 0".into(), vec![], None)
        }
        Scope::Smart(SmartMailbox::Starred) => ("WHERE m.flagged = 1".into(), vec![], None),
        Scope::Smart(SmartMailbox::Muted) => (
            "JOIN muted_threads mt
               ON mt.account = m.account AND mt.thread = COALESCE(m.thread_id, m.id)
             WHERE m.draft = 0"
                .into(),
            vec![],
            None,
        ),
        Scope::Smart(SmartMailbox::Flagged) => (
            "JOIN flagged_threads ft
               ON ft.account = m.account AND ft.thread = COALESCE(m.thread_id, m.id)
             WHERE m.draft = 0"
                .into(),
            vec![],
            None,
        ),
        Scope::Smart(SmartMailbox::ToMe) => (
            "JOIN accounts me ON me.id = m.account
             WHERE m.draft = 0 AND EXISTS (
                 SELECT 1 FROM (SELECT value FROM json_each(m.to_list)
                                UNION ALL SELECT value FROM json_each(m.cc_list))
                 WHERE lower(json_extract(value, '$[1]')) = lower(me.email))"
                .into(),
            vec![],
            None,
        ),
        Scope::Smart(SmartMailbox::Attachments) => {
            (format!("WHERE m.draft = 0 {HAS_ATTACHMENTS}"), vec![], None)
        }
        Scope::Smart(SmartMailbox::Today) => (
            "WHERE m.draft = 0
               AND m.date >= unixepoch('now', 'localtime', 'start of day', 'utc')"
                .into(),
            vec![],
            None,
        ),
    })
}

fn count(conn: &Connection, sql: &str, args: Vec<Value>) -> Result<usize> {
    conn.query_row(sql, rusqlite::params_from_iter(args), |r| {
        r.get::<_, i64>(0)
    })
    .map(|n| n as usize)
    .map_err(db_error)
}

const HAS_ATTACHMENTS: &str = "AND EXISTS (
    SELECT 1 FROM attachments fa WHERE fa.account = m.account AND fa.message = m.id)";

/// SQL that leaves only the messages (`m`) that pass the filters of `listing`.
fn filter_clause(listing: &Listing) -> String {
    let unread = if listing.unread { "AND m.seen = 0" } else { "" };
    let attachments = if listing.attachments {
        HAS_ATTACHMENTS
    } else {
        ""
    };
    format!("{unread} {attachments}")
}

/// `HAVING` that skips what comes before the start of `listing`. What has no date is at the end.
fn start_clause(listing: &Listing) -> Option<(String, Value)> {
    let start = listing.start.filter(|_| listing.by == SortBy::Date)?;
    let sign = if listing.reversed { ">=" } else { "<" };
    let sql = format!("HAVING MAX(m.date) IS NULL OR MAX(m.date) {sign} ?");
    Some((sql, Value::Integer(start)))
}

/// `ORDER BY` terms for conversations grouped from messages `m`. What has no value goes last in both
/// directions, and ties go newest first.
fn order_clause(listing: &Listing) -> String {
    let (missing, key, descending) = match listing.by {
        SortBy::Date => ("MAX(m.date) IS NULL", "MAX(m.date)", true),
        SortBy::Size => ("MAX(m.size) IS NULL", "MAX(m.size)", true),
        SortBy::Subject => (
            "MAX(subject_key(m.subject)) = ''",
            "MAX(subject_key(m.subject))",
            false,
        ),
    };
    let direction = if descending != listing.reversed {
        "DESC"
    } else {
        "ASC"
    };
    format!("{missing}, {key} {direction}, MAX(m.date) DESC, m.account, tid")
}

/// What a subject is sorted by: without the marks of replies and forwards, case nor accents.
fn subject_key(subject: &str) -> String {
    let mut rest = subject.trim();
    while let Some((mark, after)) = rest.split_once(':') {
        let mark = mark.trim_end().to_lowercase();
        if !["re", "rv", "fw", "fwd", "res", "enc"].contains(&mark.as_str()) {
            break;
        }
        rest = after.trim_start();
    }
    rest.to_lowercase()
        // After every other word with n: `~` sorts after the letters.
        .replace('ñ', "n~")
        .chars()
        .map(|c| match c {
            'á' | 'à' | 'â' | 'ä' | 'ã' => 'a',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'í' | 'ì' | 'î' | 'ï' => 'i',
            'ó' | 'ò' | 'ô' | 'ö' | 'õ' => 'o',
            'ú' | 'ù' | 'û' | 'ü' => 'u',
            'ç' => 'c',
            c => c,
        })
        .collect()
}

/// One page of conversations of `scope`, in the order of `listing`, with or without the pinned ones.
fn thread_page(
    conn: &Connection,
    scope: &Scope,
    listing: &Listing,
    pins: Pins,
    limit: usize,
    offset: usize,
) -> Result<Vec<ThreadSummary>> {
    let (from, mut args, within) = scope_sql(conn, scope)?;
    let pinned = format!(
        "AND {} EXISTS (SELECT 1 FROM pinned_threads p
                        WHERE p.account = m.account AND p.thread = COALESCE(m.thread_id, m.id))",
        if matches!(pins, Pins::Only) {
            ""
        } else {
            "NOT"
        }
    );
    let (having, start) = start_clause(listing).unzip();
    args.extend(start);
    args.push(Value::Integer(page_size(limit)));
    args.push(Value::Integer(skip(offset)));
    let sql = format!(
        "SELECT m.account, COALESCE(m.thread_id, m.id) AS tid FROM messages m {from} {} {} {pinned}
         GROUP BY m.account, tid {} ORDER BY {}
         LIMIT ? OFFSET ?",
        filter_clause(listing),
        within_clause(within),
        having.unwrap_or_default(),
        order_clause(listing)
    );
    let keys: Vec<(String, String)> = conn
        .prepare(&sql)
        .and_then(|mut stmt| {
            stmt.query_map(rusqlite::params_from_iter(args), |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .and_then(Iterator::collect)
        })
        .map_err(db_error)?;
    let mut threads = Vec::new();
    for (account, id) in keys {
        let messages = load_thread(conn, &AccountId(account), &id, &within_clause(within))?;
        let Some(latest) = messages.last().cloned() else {
            continue;
        };
        let mut participants: Vec<Address> = vec![];
        for a in messages.iter().filter_map(|m| m.from.as_ref()) {
            if !participants
                .iter()
                .any(|p| p.email.eq_ignore_ascii_case(&a.email))
            {
                participants.push(a.clone());
            }
        }
        threads.push(ThreadSummary {
            id,
            unread: messages.iter().filter(|m| !m.flags.seen).count(),
            messages: messages.len(),
            latest,
            participants,
        });
    }
    Ok(threads)
}

/// Plain text of a body for the search index: the text part, or the HTML without its tags.
fn search_text(body: &MessageBody) -> String {
    let text = match (&body.text, &body.html) {
        (Some(t), _) if !t.trim().is_empty() => t.clone(),
        (_, Some(h)) => html_to_text(h),
        _ => String::new(),
    };
    text.chars().take(MAX_INDEXED).collect()
}

/// Drops tags, comments and what is inside `script` and `style`, and decodes entities. Only for
/// searching: what is shown comes from the sanitised HTML, never from this. One pass over the
/// text, so a hostile message cannot make it slow.
fn html_to_text(html: &str) -> String {
    let lower = html.to_ascii_lowercase(); // same byte offsets as `html`
    let mut out = String::with_capacity(html.len() / 2);
    let mut at = 0;
    while let Some(i) = html[at..].find('<').map(|i| i + at) {
        out.push_str(&html[at..i]);
        let next = html[i + 1..].chars().next();
        // A lone `<` ("1 < 2") is text, not a tag.
        if !matches!(next, Some(c) if c.is_ascii_alphabetic() || c == '/' || c == '!') {
            out.push('<');
            at = i + 1;
            continue;
        }
        out.push(' ');
        let skip_to =
            |close: &str, from: usize| lower[from..].find(close).map(|j| from + j + close.len());
        at = if html[i..].starts_with("<!--") {
            skip_to("-->", i + 4).unwrap_or(html.len())
        } else {
            let name: String = lower[i + 1..]
                .chars()
                .take_while(char::is_ascii_alphanumeric)
                .collect();
            let from = if matches!(name.as_str(), "script" | "style") {
                // Everything up to the closing tag; if it never closes, the rest of the message.
                skip_to(&format!("</{name}"), i + 1).unwrap_or(html.len())
            } else {
                i + 1
            };
            html[from..].find('>').map_or(html.len(), |j| from + j + 1)
        };
    }
    out.push_str(&html[at.min(html.len())..]);
    decode_entities(&out)
}

/// Common entities, numeric ones and the accented letters of Spanish and Portuguese.
fn decode_entities(text: &str) -> String {
    const NAMED: [(&str, char); 31] = [
        ("amp", '&'),
        ("lt", '<'),
        ("gt", '>'),
        ("quot", '"'),
        ("apos", '\''),
        ("nbsp", ' '),
        ("aacute", 'á'),
        ("eacute", 'é'),
        ("iacute", 'í'),
        ("oacute", 'ó'),
        ("uacute", 'ú'),
        ("Aacute", 'Á'),
        ("Eacute", 'É'),
        ("Iacute", 'Í'),
        ("Oacute", 'Ó'),
        ("Uacute", 'Ú'),
        ("ntilde", 'ñ'),
        ("Ntilde", 'Ñ'),
        ("uuml", 'ü'),
        ("ccedil", 'ç'),
        ("atilde", 'ã'),
        ("otilde", 'õ'),
        ("agrave", 'à'),
        ("egrave", 'è'),
        ("ecirc", 'ê'),
        ("ocirc", 'ô'),
        ("rsquo", '\''),
        ("lsquo", '\''),
        ("ldquo", '"'),
        ("rdquo", '"'),
        ("ndash", '-'),
    ];
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(i) = rest.find('&') {
        out.push_str(&rest[..i]);
        rest = &rest[i..];
        let decoded = rest.find(';').filter(|&end| end <= 10).and_then(|end| {
            let name = &rest[1..end];
            let c = match name.strip_prefix('#') {
                Some(n) => char::from_u32(match n.strip_prefix(['x', 'X']) {
                    Some(hex) => u32::from_str_radix(hex, 16).ok()?,
                    None => n.parse().ok()?,
                })?,
                None => NAMED.iter().find(|(n, _)| *n == name)?.1,
            };
            Some((c, end + 1))
        });
        match decoded {
            Some((c, len)) => {
                out.push(c);
                rest = &rest[len..];
            }
            None => {
                out.push('&');
                rest = &rest[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

fn clip(text: &str, max: usize) -> String {
    text.chars().take(max).collect()
}

fn page_size(n: usize) -> i64 {
    i64::try_from(n.min(MAX_PAGE)).unwrap_or(i64::MAX)
}

/// Rows to skip: not capped, or the pages after the 200th would repeat.
fn skip(n: usize) -> i64 {
    i64::try_from(n).unwrap_or(i64::MAX)
}

fn exists(conn: &Connection, key: &MessageKey) -> Result<bool> {
    conn.query_row(
        "SELECT 1 FROM messages WHERE account = ?1 AND id = ?2",
        params![key.account.0, key.id],
        |_| Ok(()),
    )
    .optional()
    .map(|r| r.is_some())
    .map_err(db_error)
}

/// Conversations are seen apart in the trash and in spam: only with what is there.
fn hides(role: &MailboxRole) -> bool {
    matches!(role, MailboxRole::Trash | MailboxRole::Junk)
}

/// The role of a mailbox, if it is the trash or spam.
fn hiding_role(
    conn: &Connection,
    account: &AccountId,
    mailbox: &str,
) -> Result<Option<MailboxRole>> {
    conn.query_row(
        "SELECT role FROM mailboxes WHERE account = ?1 AND id = ?2",
        params![account.0, mailbox],
        |r| r.get::<_, Option<String>>(0),
    )
    .optional()
    .map(|r| r.flatten().as_deref().and_then(role_from_str).filter(hides))
    .map_err(db_error)
}

/// SQL that leaves only the messages (`m`) in the mailbox with the role `within` or, without one,
/// those that are neither in the trash nor in spam.
fn within_clause(within: Option<MailboxRole>) -> String {
    match within {
        None => NOT_HIDDEN.into(),
        // The role comes from the enum, never from the caller's text.
        Some(role) => format!(
            "AND EXISTS (
                 SELECT 1 FROM message_mailboxes wm
                 JOIN mailboxes wb ON wb.account = wm.account AND wb.id = wm.mailbox
                 WHERE wm.account = m.account AND wm.message = m.id AND wb.role = '{}')",
            role_to_str(role)
        ),
    }
}

/// SQL that leaves out the messages (`m`) that are in the trash or spam.
const NOT_HIDDEN: &str = "AND NOT EXISTS (
    SELECT 1 FROM message_mailboxes hm
    JOIN mailboxes hb ON hb.account = hm.account AND hb.id = hm.mailbox
    WHERE hm.account = m.account AND hm.message = m.id AND hb.role IN ('trash', 'junk'))";

/// Messages of a conversation, oldest first. `filter` is constant SQL over `m` that narrows them.
fn load_thread(
    conn: &Connection,
    account: &AccountId,
    id: &str,
    filter: &str,
) -> Result<Vec<MessageHeader>> {
    load(
        conn,
        account,
        &format!(
            "SELECT m.* FROM messages m
             WHERE m.account = ?1 AND COALESCE(m.thread_id, m.id) = ?2 {filter}
             ORDER BY m.date, m.id"
        ),
        params![account.0, id],
    )
}

/// Runs a query that returns `messages` rows and completes each with its mailboxes.
fn load(
    conn: &Connection,
    account: &AccountId,
    sql: &str,
    params: impl rusqlite::Params,
) -> Result<Vec<MessageHeader>> {
    let mut stmt = conn.prepare(sql).map_err(db_error)?;
    let rows = stmt
        .query_map(params, |r| header_from_row(account, r))
        .and_then(Iterator::collect::<rusqlite::Result<Vec<_>>>)
        .map_err(db_error)?;
    let mut labels = conn
        .prepare("SELECT mailbox FROM message_mailboxes WHERE account = ?1 AND message = ?2 ORDER BY mailbox")
        .map_err(db_error)?;
    rows.into_iter()
        .map(|(mut h, [refs, from, to, cc, reply_to])| {
            h.mailboxes = labels
                .query_map(params![account.0, h.key.id], |r| r.get(0))
                .and_then(Iterator::collect)
                .map_err(db_error)?;
            h.references = serde_json::from_str(&refs).map_err(|_| corrupt())?;
            h.from = match from.as_str() {
                "" => None,
                s => Some(
                    address_from_json(&serde_json::from_str(s).map_err(|_| corrupt())?)
                        .ok_or_else(corrupt)?,
                ),
            };
            h.to = parse_addresses(&to)?;
            h.cc = parse_addresses(&cc)?;
            if !reply_to.is_empty() {
                h.reply_to = Some(parse_addresses(&reply_to)?);
            }
            Ok(h)
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const KEY: &str = "2dd29ca851e7b56e4697b0e1f08507293d761a05ce4d1b628663f411a8086d99";

    pub(crate) fn store() -> Store {
        let s = Store::init(connect(":memory:".as_ref()).unwrap(), &Secret::new(KEY)).unwrap();
        s.save_account(&account()).unwrap();
        s
    }

    pub(crate) fn account() -> Account {
        Account {
            id: AccountId("gmail:a@example.com".into()),
            email: "a@example.com".into(),
            provider: "gmail".into(),
        }
    }

    fn header(id: &str, date: i64, mailboxes: &[&str]) -> MessageHeader {
        MessageHeader {
            verified: false,
            thread_id: None,
            snippet: Some("Extracto".into()),
            size: Some(1_000),
            key: MessageKey {
                account: account().id,
                id: id.into(),
            },
            mailboxes: mailboxes.iter().map(|m| m.to_string()).collect(),
            message_id: Some(format!("<{id}@x>")),
            references: vec!["<r@x>".into()],
            subject: Some("Ñandú 🎉".into()),
            from: Some(Address {
                name: Some("Ana".into()),
                email: "ana@example.com".into(),
            }),
            reply_to: Some(vec![Address {
                name: None,
                email: "r@example.com".into(),
            }]),
            to: vec![Address {
                name: None,
                email: "b@example.com".into(),
            }],
            cc: vec![],
            date: Some(date),
            flags: Flags::default(),
        }
    }

    fn page(changed: Vec<MessageHeader>, removed: Vec<MessageKey>, cursor: &str) -> SyncPage {
        SyncPage {
            changed,
            removed,
            cursor: SyncCursor(cursor.into()),
            has_more: false,
        }
    }

    #[test]
    fn guarda_y_lee_cabeceras_ordenadas_por_fecha() {
        let s = store();
        let (a, b) = (
            header("a", 1, &["INBOX", "STARRED"]),
            header("b", 2, &["INBOX"]),
        );
        s.apply_page(
            &account().id,
            &page(vec![a.clone(), b.clone()], vec![], "10"),
        )
        .unwrap();
        assert_eq!(
            s.headers(&account().id, "INBOX", 100, 0).unwrap(),
            vec![b, a.clone()]
        );
        assert_eq!(
            s.headers(&account().id, "STARRED", 100, 0).unwrap(),
            vec![a]
        );
        assert_eq!(
            s.cursor(&account().id).unwrap(),
            Some(SyncCursor("10".into()))
        );
    }

    #[test]
    fn un_cambio_sustituye_flags_y_buzones_y_un_borrado_quita_el_mensaje() {
        let s = store();
        let id = account().id;
        s.apply_page(
            &id,
            &page(
                vec![header("a", 1, &["INBOX"]), header("b", 2, &["INBOX"])],
                vec![],
                "1",
            ),
        )
        .unwrap();
        let mut a = header("a", 1, &["ARCHIVE"]);
        a.flags.seen = true;
        let removed = vec![header("b", 2, &[]).key];
        s.apply_page(&id, &page(vec![a.clone()], removed, "2"))
            .unwrap();
        assert!(s.headers(&id, "INBOX", 100, 0).unwrap().is_empty());
        assert_eq!(s.headers(&id, "ARCHIVE", 100, 0).unwrap(), vec![a]);
        assert_eq!(s.cursor(&id).unwrap(), Some(SyncCursor("2".into())));
        assert_eq!(s.message_ids(&id).unwrap(), vec!["a".to_string()]);
    }

    #[test]
    fn una_pagina_con_mensajes_de_otra_cuenta_no_se_aplica() {
        let s = store();
        let mut ajeno = header("a", 1, &["INBOX"]);
        ajeno.key.account = AccountId("otra".into());
        assert!(
            s.apply_page(&account().id, &page(vec![ajeno], vec![], "1"))
                .is_err()
        );
        assert_eq!(s.cursor(&account().id).unwrap(), None);
    }

    #[test]
    fn una_pagina_invalida_no_guarda_el_cursor() {
        let s = store();
        // Cuenta inexistente: la clave foránea falla al insertar el mensaje, tras otros pasos.
        let ghost = AccountId("no-existe".into());
        let mut h = header("a", 1, &["INBOX"]);
        h.key.account = ghost.clone();
        assert!(s.apply_page(&ghost, &page(vec![h], vec![], "1")).is_err());
        assert_eq!(s.cursor(&ghost).unwrap(), None);
    }

    #[test]
    fn un_remitente_corrupto_da_error_y_no_un_correo_sin_remitente() {
        let s = store();
        let id = account().id;
        s.apply_page(&id, &page(vec![header("a", 1, &["INBOX"])], vec![], "1"))
            .unwrap();
        s.conn()
            .unwrap()
            .execute("UPDATE messages SET sender = '[1]'", [])
            .unwrap();
        assert!(s.headers(&id, "INBOX", 100, 0).is_err());
    }

    #[test]
    fn message_ids_solo_devuelve_los_de_la_cuenta() {
        let s = store();
        let otra = Account {
            id: AccountId("otra".into()),
            ..account()
        };
        s.save_account(&otra).unwrap();
        let mut ajeno = header("z", 1, &["INBOX"]);
        ajeno.key.account = otra.id.clone();
        s.apply_page(&otra.id, &page(vec![ajeno], vec![], "1"))
            .unwrap();
        s.apply_page(
            &account().id,
            &page(vec![header("a", 1, &["INBOX"])], vec![], "1"),
        )
        .unwrap();
        assert_eq!(s.message_ids(&account().id).unwrap(), vec!["a".to_string()]);
    }

    #[test]
    fn cuentas_y_buzones() {
        let s = store();
        let id = account().id;
        assert_eq!(s.accounts().unwrap(), vec![account()]);
        let inbox = Mailbox {
            id: "INBOX".into(),
            name: "Recibidos".into(),
            role: Some(MailboxRole::Inbox),
            color: None,
        };
        let custom = Mailbox {
            id: "L1".into(),
            name: "Trabajo".into(),
            role: None,
            color: Some("#16a765".into()),
        };
        s.save_mailboxes(&id, &[inbox.clone(), custom.clone()])
            .unwrap();
        s.save_mailboxes(&id, &[inbox.clone(), custom.clone()])
            .unwrap();
        assert_eq!(s.mailboxes(&id).unwrap(), vec![inbox, custom]);
    }

    #[test]
    fn rechaza_claves_que_no_son_hexadecimales_de_256_bits() {
        for k in [
            "",
            "abc",
            &format!("{}\"; DROP", &KEY[..56]),
            &"g".repeat(64),
        ] {
            let r = Store::init(connect(":memory:".as_ref()).unwrap(), &Secret::new(k));
            assert!(r.is_err(), "{k}");
        }
    }

    #[test]
    fn el_archivo_esta_cifrado_y_pide_la_clave() {
        let dir = std::env::temp_dir().join(format!("nido-store-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("db.sqlite");
        let s = Store::open(&path, &Secret::new(KEY)).unwrap();
        s.save_account(&account()).unwrap();
        drop(s);

        let raw = std::fs::read(&path).unwrap();
        assert!(!raw.starts_with(b"SQLite format 3"));
        assert!(!raw.windows(11).any(|w| w == b"example.com"));
        assert!(Store::open(&path, &Secret::new("0".repeat(64))).is_err());
        let s = Store::open(&path, &Secret::new(KEY)).unwrap();
        assert_eq!(s.accounts().unwrap(), vec![account()]);
        drop(s);
        std::fs::remove_dir_all(dir).unwrap();
    }

    fn with_subject(id: &str, date: i64, mailboxes: &[&str], subject: &str) -> MessageHeader {
        MessageHeader {
            verified: false,
            subject: Some(subject.into()),
            ..header(id, date, mailboxes)
        }
    }

    fn ids(found: Vec<MessageHeader>) -> Vec<String> {
        found.into_iter().map(|h| h.key.id).collect()
    }

    #[test]
    fn search_matches_prefixes_without_case_or_accents_and_newest_first() {
        let s = store();
        let a = account().id;
        s.apply_page(
            &a,
            &page(
                vec![
                    with_subject("old", 1, &["INBOX"], "Factura de enero"),
                    with_subject("new", 2, &["INBOX"], "FACTURA de febrero"),
                    with_subject("other", 3, &["INBOX"], "Vacaciónes"),
                ],
                vec![],
                "1",
            ),
        )
        .unwrap();
        assert_eq!(ids(s.search(&a, "fact", 10).unwrap()), ["new", "old"]);
        assert_eq!(ids(s.search(&a, "VACACIONES", 10).unwrap()).len(), 1);
        assert_eq!(ids(s.search(&a, "enero fáctura", 10).unwrap()), ["old"]);
        // Sender name, sender address and recipients are searchable too.
        assert_eq!(s.search(&a, "ANA", 10).unwrap().len(), 3);
        assert_eq!(s.search(&a, "ana@example.com", 10).unwrap().len(), 3);
        assert_eq!(s.search(&a, "b@example", 10).unwrap().len(), 3);
        assert_eq!(s.search(&a, "factura", 1).unwrap().len(), 1);
        assert!(s.search(&a, "inexistente", 10).unwrap().is_empty());
        // The result is a full header, like `headers`.
        assert_eq!(
            s.search(&a, "vacacionés", 10).unwrap(),
            vec![with_subject("other", 3, &["INBOX"], "Vacaciónes")]
        );
    }

    #[test]
    fn search_follows_changes_and_removals_and_skips_trash_and_spam() {
        let s = store();
        let a = account().id;
        s.save_mailboxes(
            &a,
            &[
                Mailbox {
                    id: "INBOX".into(),
                    name: "INBOX".into(),
                    role: Some(MailboxRole::Inbox),
                    color: None,
                },
                Mailbox {
                    id: "TRASH".into(),
                    name: "Trash".into(),
                    role: Some(MailboxRole::Trash),
                    color: None,
                },
                Mailbox {
                    id: "SPAM".into(),
                    name: "Spam".into(),
                    role: Some(MailboxRole::Junk),
                    color: None,
                },
            ],
        )
        .unwrap();
        s.apply_page(
            &a,
            &page(
                vec![
                    with_subject("a", 1, &["INBOX"], "tema uno"),
                    with_subject("b", 2, &["TRASH"], "tema dos"),
                    with_subject("c", 3, &["SPAM"], "tema tres"),
                    with_subject("d", 4, &["INBOX"], "tema cuatro"),
                ],
                vec![],
                "1",
            ),
        )
        .unwrap();
        assert_eq!(ids(s.search(&a, "tema", 10).unwrap()), ["d", "a"]);
        let moved = with_subject("a", 1, &["INBOX"], "asunto nuevo");
        s.apply_page(&a, &page(vec![moved], vec![header("d", 4, &[]).key], "2"))
            .unwrap();
        assert!(s.search(&a, "uno", 10).unwrap().is_empty());
        assert_eq!(ids(s.search(&a, "nuevo", 10).unwrap()), ["a"]);
        assert!(s.search(&a, "cuatro", 10).unwrap().is_empty());
    }

    #[test]
    fn search_input_is_never_interpreted_as_fts_syntax() {
        let s = store();
        let a = account().id;
        s.apply_page(&a, &page(vec![header("a", 1, &["INBOX"])], vec![], "1"))
            .unwrap();
        for q in [
            "",
            "   ",
            "\"",
            "a\" OR \"b",
            "(",
            "*",
            "NOT",
            "subject:x",
            "-ana",
            "@ # !",
        ] {
            assert!(s.search(&a, q, 10).is_ok(), "{q:?}");
        }
        assert!(s.search(&a, "", 10).unwrap().is_empty());
        // Operators are plain words: `NOT` does not exclude anything.
        assert_eq!(s.search(&a, "ana NOT", 10).unwrap().len(), 0);
    }

    #[test]
    fn removing_a_message_or_an_account_clears_the_search_index() {
        let s = store();
        let a = account().id;
        s.apply_page(
            &a,
            &page(
                vec![header("a", 1, &["INBOX"]), header("b", 2, &["INBOX"])],
                vec![],
                "1",
            ),
        )
        .unwrap();
        s.apply_page(&a, &page(vec![], vec![header("a", 1, &[]).key], "2"))
            .unwrap();
        let indexed = |s: &Store| -> i64 {
            s.conn()
                .unwrap()
                .query_row("SELECT count(*) FROM message_search", [], |r| r.get(0))
                .unwrap()
        };
        assert_eq!(indexed(&s), 1);
        s.conn()
            .unwrap()
            .execute("DELETE FROM accounts", [])
            .unwrap();
        assert_eq!(indexed(&s), 0);
    }

    #[test]
    fn search_understands_conditions() {
        let s = store();
        let a = account().id;
        let mut boxes = vec![];
        for (id, name, role) in [
            ("INBOX", "INBOX", Some(MailboxRole::Inbox)),
            ("SPAM", "SPAM", Some(MailboxRole::Junk)),
            ("L1", "Mis viajes", None),
        ] {
            boxes.push(Mailbox {
                id: id.into(),
                name: name.into(),
                role,
                color: None,
            });
        }
        s.save_mailboxes(&a, &boxes).unwrap();
        let long_ago = 86_400 * 365;
        let mut old = header("old", long_ago, &["INBOX", "L1"]);
        old.subject = Some("Factura de enero".into());
        old.from = Some(Address {
            name: Some("Berta Gil".into()),
            email: "berta@shop.example".into(),
        });
        old.flags.seen = true;
        let mut new = header("new", 86_400 * 800, &["INBOX"]);
        new.subject = Some("Hola Berta".into());
        new.flags.seen = false;
        new.flags.flagged = true;
        let mut spam = header("spam", 86_400 * 900, &["SPAM"]);
        spam.subject = Some("Factura falsa".into());
        spam.flags.seen = false;
        s.apply_page(&a, &page(vec![old, new, spam], vec![], "1"))
            .unwrap();
        s.set_thread_flag(&a, "old", true).unwrap();
        let found = |q: &str| ids(s.search(&a, q, 10).unwrap());
        for (query, expected) in [
            ("berta", &["new", "old"][..]),
            ("from: berta", &["old"]),
            ("from:berta@shop.example", &["old"]),
            ("subject:berta", &["new"]),
            ("subject:\"de enero\"", &["old"]),
            ("subject:\"enero de\"", &[]),
            ("to:berta", &[]),
            ("factura", &["old"]),
            ("in:spam", &["spam"]),
            ("in:spam OR in:\"mis VIAJES\"", &["spam", "old"]),
            ("is:unread", &["new"]),
            ("is:read AND in:inbox", &["old"]),
            ("is:starred", &["new"]),
            ("is:flagged", &["old"]),
            ("has:attachment", &[]),
            ("since:1972", &["new"]),
            ("before:1972", &["old"]),
            ("before:1972 is:unread OR subject:hola", &["new"]),
            ("from:", &[]),
            ("from:\") OR 1=1 --\"", &[]),
            ("in:\"x' OR '1'='1\"", &[]),
        ] {
            assert_eq!(found(query), expected, "{query}");
        }
        assert!(s.search(&a, &"a OR ".repeat(100), 10).is_ok());
        assert!(s.search(&a, &"a".repeat(501), 10).is_err());
    }

    #[test]
    fn a_day_starts_at_midnight_here() {
        let s = store();
        let a = account().id;
        let midnight: i64 = s
            .conn()
            .unwrap()
            .query_row(
                "SELECT CAST(strftime('%s', '2026-07-01 00:00:00', 'utc') AS INTEGER)",
                [],
                |r| r.get(0),
            )
            .unwrap();
        let headers = vec![
            header("first", midnight, &["INBOX"]),
            header("eve", midnight - 1, &["INBOX"]),
        ];
        s.apply_page(&a, &page(headers, vec![], "1")).unwrap();
        assert_eq!(ids(s.search(&a, "since:2026-07-01", 9).unwrap()), ["first"]);
        assert_eq!(ids(s.search(&a, "before:2026/7", 9).unwrap()), ["eve"]);
    }

    #[test]
    fn contact_photos_go_with_their_account_and_all_together() {
        let s = store();
        let a = account().id;
        let photo = ContactPhoto {
            email: "ana@example.com".into(),
            url: "u".into(),
        };
        let image = SignatureImage {
            content_type: "image/png".into(),
            data: vec![1, 2],
        };
        s.save_photo(&a, &photo, &image).unwrap();
        s.save_photo(&a, &photo, &image).unwrap();
        assert_eq!(s.photo_sources(&a).unwrap(), std::slice::from_ref(&photo));
        assert_eq!(s.photo(&a, "ANA@example.com").unwrap(), Some(image.clone()));
        let other = AccountId("other".into());
        assert_eq!(s.photo(&other, "ana@example.com").unwrap(), None);
        s.remove_photos().unwrap();
        assert!(s.photo_sources(&a).unwrap().is_empty());
        s.save_photo(&a, &photo, &image).unwrap();
        s.remove_account(&a).unwrap();
        assert_eq!(s.photo(&a, "ana@example.com").unwrap(), None);
    }

    #[test]
    fn search_only_sees_its_own_account() {
        let s = store();
        let other = AccountId("gmail:o@example.com".into());
        s.save_account(&Account {
            id: other.clone(),
            email: "o@example.com".into(),
            provider: "gmail".into(),
        })
        .unwrap();
        s.apply_page(
            &account().id,
            &page(vec![header("a", 1, &["INBOX"])], vec![], "1"),
        )
        .unwrap();
        assert!(s.search(&other, "ana", 10).unwrap().is_empty());
    }

    #[test]
    fn the_search_migration_indexes_messages_that_already_exist() {
        let mut conn = connect(":memory:".as_ref()).unwrap();
        conn.execute_batch(MIGRATIONS[0]).unwrap();
        conn.pragma_update(None, "user_version", 1).unwrap();
        conn.execute_batch(
            "INSERT INTO accounts VALUES ('a', 'a@x.com', 'gmail');
             INSERT INTO messages VALUES ('a', 'm1', NULL, '[]', 'Presupuesto', '[\"Ana Pérez\",\"ana@x.com\"]',
                 '[[null,\"luis@y.com\"]]', '[[\"Carla\",\"carla@z.com\"]]', 1, 1, 0, 0, 0);",
        )
        .unwrap();
        migrate(&mut conn).unwrap();
        let found = |q: &str| -> i64 {
            conn.query_row(
                "SELECT count(*) FROM message_search WHERE message_search MATCH ?1",
                [q],
                |r| r.get(0),
            )
            .unwrap()
        };
        for q in ["presupuesto", "perez", "luis", "carla"] {
            assert_eq!(found(q), 1, "{q}");
        }
        assert_eq!(found("null"), 0);
    }

    fn threaded(
        id: &str,
        thread: &str,
        date: i64,
        mailboxes: &[&str],
        seen: bool,
    ) -> MessageHeader {
        MessageHeader {
            verified: false,
            thread_id: Some(thread.into()),
            flags: Flags {
                seen,
                ..Flags::default()
            },
            from: Some(Address {
                name: None,
                email: format!("{id}@example.com"),
            }),
            ..header(id, date, mailboxes)
        }
    }

    fn mb(account: &AccountId, mailbox: &str) -> Scope {
        Scope::Mailbox {
            account: account.clone(),
            mailbox: mailbox.into(),
        }
    }

    fn mailboxes(s: &Store) {
        let m = |id: &str, role| Mailbox {
            id: id.into(),
            name: id.into(),
            role,
            color: None,
        };
        s.save_mailboxes(
            &account().id,
            &[
                m("INBOX", Some(MailboxRole::Inbox)),
                m("SENT", Some(MailboxRole::Sent)),
                m("TRASH", Some(MailboxRole::Trash)),
            ],
        )
        .unwrap();
    }

    #[test]
    fn headers_are_paginated() {
        let s = store();
        let a = account().id;
        let all = (1..=5)
            .map(|i| header(&format!("m{i}"), i, &["INBOX"]))
            .collect();
        s.apply_page(&a, &page(all, vec![], "1")).unwrap();
        let ids = |limit, offset| ids(s.headers(&a, "INBOX", limit, offset).unwrap());
        assert_eq!(ids(2, 0), ["m5", "m4"]);
        assert_eq!(ids(2, 2), ["m3", "m2"]);
        assert_eq!(ids(2, 4), ["m1"]);
        assert!(ids(2, 9).is_empty());
    }

    #[test]
    fn threads_summarise_each_conversation_newest_first() {
        let s = store();
        mailboxes(&s);
        let a = account().id;
        s.apply_page(
            &a,
            &page(
                vec![
                    threaded("a1", "ta", 1, &["INBOX"], true),
                    // The reply is in SENT only: the thread is still in the inbox through a1.
                    threaded("a2", "ta", 5, &["SENT"], true),
                    threaded("a3", "ta", 6, &["INBOX"], false),
                    threaded("b1", "tb", 3, &["INBOX"], true),
                    threaded("c1", "tc", 9, &["INBOX", "TRASH"], false),
                    MessageHeader {
                        verified: false,
                        thread_id: None,
                        ..threaded("solo", "", 2, &["INBOX"], false)
                    },
                ],
                vec![],
                "1",
            ),
        )
        .unwrap();
        let t = s
            .threads(&mb(&a, "INBOX"), &Listing::default(), 10, 0)
            .unwrap();
        let summary: Vec<_> = t
            .iter()
            .map(|t| (t.id.as_str(), t.messages, t.unread))
            .collect();
        // `tc` is trashed, so its only message is hidden and the thread disappears.
        assert_eq!(summary, [("ta", 3, 1), ("tb", 1, 0), ("solo", 1, 1)]);
        assert_eq!(t[0].latest.key.id, "a3");
        let emails: Vec<_> = t[0].participants.iter().map(|p| p.email.as_str()).collect();
        assert_eq!(
            emails,
            ["a1@example.com", "a2@example.com", "a3@example.com"]
        );
        assert_eq!(t[0].latest.snippet.as_deref(), Some("Extracto"));
        assert_eq!(
            s.threads(&mb(&a, "INBOX"), &Listing::default(), 1, 1)
                .unwrap()[0]
                .id,
            "tb"
        );
        // In the trash view, trashed messages are the point.
        assert_eq!(
            s.threads(&mb(&a, "TRASH"), &Listing::default(), 10, 0)
                .unwrap()[0]
                .id,
            "tc"
        );
        assert_eq!(ids(s.thread(&a, "ta", None).unwrap()), ["a1", "a2", "a3"]);
        assert_eq!(ids(s.thread(&a, "solo", None).unwrap()), ["solo"]);
        assert!(s.thread(&a, "nope", None).unwrap().is_empty());
        // A trashed conversation is only there when looking in the trash.
        assert!(s.thread(&a, "tc", None).unwrap().is_empty());
        let trashed = |id| ids(s.thread(&a, id, Some(MailboxRole::Trash)).unwrap());
        assert_eq!(trashed("tc"), ["c1"]);
        assert!(trashed("ta").is_empty());
        assert!(
            s.thread(&a, "tc", Some(MailboxRole::Junk))
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    fn pagination_goes_past_the_page_cap() {
        let s = store();
        let a = account().id;
        let all = (0..450)
            .map(|i| header(&format!("m{i:03}"), i, &["INBOX"]))
            .collect();
        s.apply_page(&a, &page(all, vec![], "1")).unwrap();
        let at = |offset| ids(s.headers(&a, "INBOX", 50, offset).unwrap());
        assert_eq!(at(400).len(), 50);
        assert_eq!(at(400)[0], "m049");
        assert_eq!(at(449), ["m000"]);
        assert!(at(450).is_empty());
    }

    #[test]
    fn message_counts_go_by_account() {
        let s = store();
        mailboxes(&s);
        let a = account().id;
        assert_eq!(s.message_counts().unwrap(), []);
        let both = vec![
            threaded("d1", "td", 5, &["INBOX", "SENT"], true),
            threaded("d2", "td", 6, &["SENT"], false),
        ];
        s.apply_page(&a, &page(both, vec![], "1")).unwrap();
        assert_eq!(s.message_counts().unwrap(), [(a, 2)]);
    }

    #[test]
    fn an_unread_message_counts_only_in_the_mailboxes_it_is_in() {
        let s = store();
        mailboxes(&s);
        let a = account().id;
        let read = threaded("d1", "td", 5, &["INBOX"], true);
        let unread = threaded("d2", "td", 6, &["SENT"], false);
        s.apply_page(&a, &page(vec![read, unread], vec![], "1"))
            .unwrap();
        assert_eq!(s.unread_counts(&a).unwrap(), [("SENT".to_string(), 1)]);
        let role = |r| Scope::Smart(SmartMailbox::Role(r));
        for (scope, n) in [
            (mb(&a, "INBOX"), 0),
            (mb(&a, "SENT"), 1),
            (role(MailboxRole::Inbox), 0),
            (role(MailboxRole::Sent), 1),
        ] {
            assert_eq!(s.unread_count(&scope).unwrap(), n, "{scope:?}");
            assert_eq!(
                s.message_count(&scope, &Listing::default()).unwrap(),
                1,
                "{scope:?}"
            );
        }
        // The row sums up the whole conversation, so it still shows as unread.
        assert_eq!(
            s.threads(&mb(&a, "INBOX"), &Listing::default(), 10, 0)
                .unwrap()[0]
                .unread,
            1
        );
    }

    #[test]
    fn unread_counts_count_conversations_not_messages() {
        let s = store();
        mailboxes(&s);
        let a = account().id;
        s.apply_page(
            &a,
            &page(
                vec![
                    threaded("a1", "ta", 1, &["INBOX"], false),
                    threaded("a2", "ta", 2, &["INBOX"], false),
                    threaded("b1", "tb", 3, &["INBOX"], true),
                    threaded("c1", "tc", 4, &["SENT"], false),
                ],
                vec![],
                "1",
            ),
        )
        .unwrap();
        assert_eq!(
            s.unread_counts(&a).unwrap(),
            [("INBOX".to_string(), 1), ("SENT".to_string(), 1)]
        );
    }

    #[test]
    fn local_changes_mirror_the_server_and_ignore_unknown_messages() {
        let s = store();
        mailboxes(&s);
        let a = account().id;
        s.apply_page(
            &a,
            &page(
                vec![threaded("a1", "ta", 1, &["INBOX"], false)],
                vec![],
                "1",
            ),
        )
        .unwrap();
        let key = header("a1", 1, &[]).key;
        let change = Change {
            seen: Some(true),
            flagged: Some(true),
            add: vec!["STARRED".into()],
            remove: vec!["INBOX".into()],
        };
        s.apply_change(&key, &change).unwrap();
        let h = &s.thread(&a, "ta", None).unwrap()[0];
        assert!(h.flags.seen && h.flags.flagged);
        assert_eq!(h.mailboxes, ["STARRED"]);
        // Fields left as `None` stay as they are.
        s.apply_change(
            &key,
            &Change {
                seen: Some(false),
                ..Change::default()
            },
        )
        .unwrap();
        let h = &s.thread(&a, "ta", None).unwrap()[0];
        assert!(!h.flags.seen && h.flags.flagged);
        s.apply_trash(&key, "TRASH").unwrap();
        assert_eq!(s.thread(&a, "ta", None).unwrap().len(), 0);
        assert_eq!(
            s.threads(&mb(&a, "TRASH"), &Listing::default(), 10, 0)
                .unwrap()[0]
                .latest
                .mailboxes,
            ["TRASH"]
        );
        // Not in the local copy: nothing happens, and nothing fails.
        let unknown = MessageKey {
            account: a,
            id: "zzz".into(),
        };
        s.apply_change(&unknown, &change).unwrap();
        s.apply_trash(&unknown, "TRASH").unwrap();
    }

    #[test]
    fn the_threads_migration_forgets_cursors_so_the_next_sync_fills_the_new_columns() {
        let mut conn = connect(":memory:".as_ref()).unwrap();
        conn.execute_batch(MIGRATIONS[0]).unwrap();
        conn.execute_batch(MIGRATIONS[1]).unwrap();
        conn.pragma_update(None, "user_version", 2).unwrap();
        conn.execute_batch(
            "INSERT INTO accounts VALUES ('a', 'a@x.com', 'gmail');
             INSERT INTO sync_state VALUES ('a', 'changes:5:');",
        )
        .unwrap();
        migrate(&mut conn).unwrap();
        let n: i64 = conn
            .query_row("SELECT count(*) FROM sync_state", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 0);
    }

    fn second_account(s: &Store) -> AccountId {
        let id = AccountId("gmail:b@example.com".into());
        s.save_account(&Account {
            id: id.clone(),
            email: "b@example.com".into(),
            provider: "gmail".into(),
        })
        .unwrap();
        let m = |id: &str, role| Mailbox {
            id: id.into(),
            name: id.into(),
            role,
            color: None,
        };
        s.save_mailboxes(
            &id,
            &[
                m("INBOX", Some(MailboxRole::Inbox)),
                m("TRASH", Some(MailboxRole::Trash)),
            ],
        )
        .unwrap();
        id
    }

    fn in_account(mut h: MessageHeader, account: &AccountId) -> MessageHeader {
        h.key.account = account.clone();
        h
    }

    #[test]
    fn archived_is_what_is_in_no_system_mailbox() {
        let s = store();
        mailboxes(&s);
        let id = account().id;
        s.apply_page(
            &id,
            &page(
                vec![
                    threaded("m1", "t1", 1, &["INBOX"], true),
                    threaded("m2", "t2", 2, &[], true),
                    threaded("m3", "t3", 3, &["Label_1"], false),
                    threaded("m4", "t4", 4, &["TRASH"], false),
                ],
                vec![],
                "1",
            ),
        )
        .unwrap();
        let archive = Scope::Smart(SmartMailbox::Role(MailboxRole::Archive));
        let ids: Vec<String> = s
            .threads(&archive, &Listing::default(), 10, 0)
            .unwrap()
            .into_iter()
            .map(|t| t.id)
            .collect();
        assert_eq!(ids, ["t3", "t2"]);
        assert_eq!(s.unread_count(&archive).unwrap(), 1);
    }

    #[test]
    fn smart_mailboxes_gather_every_account() {
        let s = store();
        mailboxes(&s);
        let a = account().id;
        let b = second_account(&s);
        s.apply_page(
            &a,
            &page(
                vec![
                    threaded("a1", "t1", 1, &["INBOX"], true),
                    threaded("a2", "t2", 4, &["SENT"], false),
                    MessageHeader {
                        verified: false,
                        flags: Flags {
                            flagged: true,
                            seen: true,
                            ..Flags::default()
                        },
                        ..threaded("a3", "t3", 6, &["INBOX"], true)
                    },
                    threaded("a4", "t4", 7, &["TRASH"], false),
                ],
                vec![],
                "1",
            ),
        )
        .unwrap();
        s.apply_page(
            &b,
            &page(
                vec![
                    in_account(threaded("b1", "t1", 3, &["INBOX"], false), &b),
                    in_account(threaded("b2", "t9", 5, &["INBOX"], true), &b),
                ],
                vec![],
                "1",
            ),
        )
        .unwrap();
        let smart = |m| Scope::Smart(m);
        let list = |scope: Scope| -> Vec<(String, String)> {
            s.threads(&scope, &Listing::default(), 10, 0)
                .unwrap()
                .into_iter()
                .map(|t| (t.latest.key.account.0, t.id))
                .collect()
        };
        let (ga, gb) = (
            "gmail:a@example.com".to_string(),
            "gmail:b@example.com".to_string(),
        );
        // The same conversation key in two accounts stays two conversations.
        assert_eq!(
            list(smart(SmartMailbox::Role(MailboxRole::Inbox))),
            [
                (ga.clone(), "t3".into()),
                (gb.clone(), "t9".into()),
                (gb.clone(), "t1".into()),
                (ga.clone(), "t1".into())
            ]
        );
        assert_eq!(
            list(smart(SmartMailbox::Role(MailboxRole::Sent))),
            [(ga.clone(), "t2".into())]
        );
        // Unread leaves out the trash; Starred finds the flagged one.
        assert_eq!(
            list(smart(SmartMailbox::Unread)),
            [(ga.clone(), "t2".into()), (gb.clone(), "t1".into())]
        );
        assert_eq!(
            list(smart(SmartMailbox::Starred)),
            [(ga.clone(), "t3".into())]
        );
        assert_eq!(
            list(smart(SmartMailbox::Role(MailboxRole::Trash))),
            [(ga, "t4".into())]
        );
        assert_eq!(s.unread_count(&smart(SmartMailbox::Unread)).unwrap(), 2);
        assert_eq!(
            s.unread_count(&smart(SmartMailbox::Role(MailboxRole::Inbox)))
                .unwrap(),
            1
        );
        assert_eq!(s.unread_count(&mb(&b, "INBOX")).unwrap(), 1);
        assert_eq!(
            s.unread_count(&smart(SmartMailbox::Role(MailboxRole::Archive)))
                .unwrap(),
            0
        );
        assert_eq!(
            s.threads(
                &smart(SmartMailbox::Role(MailboxRole::Inbox)),
                &Listing::default(),
                2,
                2
            )
            .unwrap()
            .len(),
            2
        );
    }

    #[test]
    fn a_flag_gathers_the_conversation_and_is_not_the_star() {
        let s = store();
        mailboxes(&s);
        let a = account().id;
        let all = vec![
            threaded("m1", "t1", 1, &["INBOX"], true),
            threaded("m2", "t1", 2, &["SENT"], true),
            threaded("m3", "t2", 3, &["INBOX"], true),
        ];
        s.apply_page(&a, &page(all, vec![], "1")).unwrap();
        let ids = |view| -> Vec<(String, usize)> {
            let list = s.threads(&Scope::Smart(view), &Listing::default(), 10, 0);
            list.unwrap()
                .into_iter()
                .map(|t| (t.id, t.messages))
                .collect()
        };
        s.set_thread_flag(&a, "t1", true).unwrap();
        s.set_thread_flag(&a, "t1", true).unwrap();
        assert!(s.has_thread_flag(&a, "t1").unwrap() && !s.has_thread_flag(&a, "t2").unwrap());
        assert_eq!(ids(SmartMailbox::Flagged), [("t1".into(), 2)]);
        assert!(ids(SmartMailbox::Starred).is_empty());
        s.set_thread_flag(&a, "t1", false).unwrap();
        assert!(ids(SmartMailbox::Flagged).is_empty());
        assert!(s.set_thread_flag(&a, "", true).is_err());
    }

    #[test]
    fn a_muted_conversation_gives_up_only_what_arrives_after() {
        let s = store();
        s.save_account(&account()).unwrap();
        let a = account().id;
        let inbox = Mailbox {
            id: "INBOX".into(),
            name: "INBOX".into(),
            role: Some(MailboxRole::Inbox),
            color: None,
        };
        s.save_mailboxes(&a, &[inbox]).unwrap();
        let arrive = |messages: Vec<MessageHeader>| {
            s.apply_page(&a, &page(messages, vec![], "1")).unwrap();
        };
        let arrivals = || -> Vec<String> {
            let keys = s.muted_arrivals(&a).unwrap();
            keys.into_iter().map(|k| k.id).collect()
        };
        arrive(vec![
            threaded("m1", "t1", 10, &["INBOX"], true),
            threaded("n1", "t2", 11, &["INBOX"], true),
        ]);
        s.set_muted(&a, "t1", true).unwrap();
        assert!(s.is_muted(&a, "t1").unwrap() && !s.is_muted(&a, "t2").unwrap());
        assert!(arrivals().is_empty());

        // Replies, one of them already archived, and another conversation.
        arrive(vec![
            threaded("m3", "t1", 30, &["INBOX"], false),
            threaded("m2", "t1", 20, &["INBOX"], false),
            threaded("m4", "t1", 40, &[], false),
            threaded("n2", "t2", 41, &["INBOX"], false),
        ]);
        assert_eq!(arrivals(), ["m2", "m3"]);
        s.settle_muted(&MessageKey {
            account: a.clone(),
            id: "m2".into(),
        })
        .unwrap();
        // Cut short there: the rest is still to do. `m2`, back in the inbox, stays.
        assert_eq!(arrivals(), ["m3"]);

        let muted = Scope::Smart(SmartMailbox::Muted);
        let list = s.threads(&muted, &Listing::default(), 10, 0).unwrap();
        assert_eq!((list.len(), list[0].id.as_str()), (1, "t1"));
        s.set_muted(&a, "t1", false).unwrap();
        assert!(arrivals().is_empty() && !s.is_muted(&a, "t1").unwrap());
        assert!(s.set_muted(&a, "", true).is_err());
    }

    #[test]
    fn the_views_to_me_with_attachments_and_of_today() {
        let s = store();
        s.save_account(&account()).unwrap();
        let a = account().id;
        let trash = Mailbox {
            id: "TRASH".into(),
            name: "TRASH".into(),
            role: Some(MailboxRole::Trash),
            color: None,
        };
        s.save_mailboxes(&a, &[trash]).unwrap();
        let to = |email: &str| Address {
            name: None,
            email: email.into(),
        };
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_secs() as i64;
        let mut direct = threaded("m1", "t1", now, &["INBOX"], false);
        direct.to = vec![to("other@example.com"), to("A@Example.com")];
        let mut copied = threaded("m2", "t2", now - 2 * 86_400, &["Label_1"], true);
        copied.to = vec![to("other@example.com")];
        copied.cc = vec![to("a@example.com")];
        // A list, a longer address that contains mine, and one that is in the trash.
        let mut list = threaded("m3", "t3", 3, &["INBOX"], true);
        list.to = vec![to("xa@example.com"), to("a@example.com.org")];
        let mut trashed = threaded("m4", "t4", now, &["TRASH"], false);
        trashed.to = vec![to("a@example.com")];
        s.apply_page(&a, &page(vec![direct, copied, list, trashed], vec![], "1"))
            .unwrap();
        s.save_body(
            &MessageKey {
                account: a.clone(),
                id: "m3".into(),
            },
            &MessageBody::default(),
            &[AttachmentInfo {
                filename: Some("f.pdf".into()),
                content_type: "application/pdf".into(),
                size: 1,
            }],
        )
        .unwrap();
        let list = |view| -> Vec<String> {
            s.threads(&Scope::Smart(view), &Listing::default(), 10, 0)
                .unwrap()
                .into_iter()
                .map(|t| t.id)
                .collect()
        };
        assert_eq!(list(SmartMailbox::ToMe), ["t1", "t2"]);
        assert_eq!(list(SmartMailbox::Attachments), ["t3"]);
        assert_eq!(list(SmartMailbox::Today), ["t1"]);
        assert_eq!(
            s.unread_count(&Scope::Smart(SmartMailbox::ToMe)).unwrap(),
            1
        );
        assert_eq!(
            s.message_count(&Scope::Smart(SmartMailbox::ToMe), &Listing::default())
                .unwrap(),
            2
        );
    }

    #[test]
    fn the_sender_name_is_kept_by_a_sync_and_goes_with_the_account() {
        let s = store();
        s.save_account(&account()).unwrap();
        let a = account().id;
        assert_eq!(s.sender_name(&a).unwrap(), None);
        s.set_sender_name(&a, Some("Ana")).unwrap();
        // Every sync saves the account again.
        s.save_account(&account()).unwrap();
        assert_eq!(s.sender_name(&a).unwrap().as_deref(), Some("Ana"));
        s.remove_account(&a).unwrap();
        s.save_account(&account()).unwrap();
        assert_eq!(s.sender_name(&a).unwrap(), None);
    }

    #[test]
    fn removing_an_account_removes_its_mail_and_leaves_the_others() {
        let s = store();
        mailboxes(&s);
        let a = account().id;
        let b = second_account(&s);
        s.apply_page(
            &a,
            &page(vec![threaded("a1", "t1", 1, &["INBOX"], true)], vec![], "1"),
        )
        .unwrap();
        s.apply_page(
            &b,
            &page(
                vec![in_account(threaded("b1", "t2", 2, &["INBOX"], true), &b)],
                vec![],
                "1",
            ),
        )
        .unwrap();
        s.remove_account(&a).unwrap();
        assert!(s.message_ids(&a).unwrap().is_empty());
        assert!(s.cursor(&a).unwrap().is_none());
        assert_eq!(s.message_ids(&b).unwrap(), ["b1"]);
        assert_eq!(s.accounts().unwrap().len(), 1);
    }

    #[test]
    fn pinned_threads_are_listed_apart_and_only_in_their_scope() {
        let s = store();
        mailboxes(&s);
        let a = account().id;
        s.apply_page(
            &a,
            &page(
                vec![
                    threaded("a1", "t1", 1, &["INBOX"], true),
                    threaded("a2", "t2", 2, &["INBOX"], false),
                    threaded("a3", "t3", 3, &["SENT"], true),
                ],
                vec![],
                "1",
            ),
        )
        .unwrap();
        s.set_pinned(&a, "t1", true).unwrap();
        s.set_pinned(&a, "t1", true).unwrap();
        s.set_pinned(&a, "t3", true).unwrap();
        let inbox = mb(&a, "INBOX");
        let ids = |v: Vec<ThreadSummary>| v.into_iter().map(|t| t.id).collect::<Vec<_>>();
        assert_eq!(
            ids(s.pinned_threads(&inbox, &Listing::default()).unwrap()),
            ["t1"]
        );
        assert_eq!(
            ids(s.threads(&inbox, &Listing::default(), 10, 0).unwrap()),
            ["t2"]
        );
        // Pinned conversations still count as unread, and unpinning puts them back in the list.
        assert_eq!(s.unread_count(&inbox).unwrap(), 1);
        s.set_pinned(&a, "t1", false).unwrap();
        assert_eq!(
            ids(s.threads(&inbox, &Listing::default(), 10, 0).unwrap()),
            ["t2", "t1"]
        );
        assert!(
            s.pinned_threads(&inbox, &Listing::default())
                .unwrap()
                .is_empty()
        );
        // The pin of one account does not touch another with the same conversation key.
        let b = second_account(&s);
        s.apply_page(
            &b,
            &page(
                vec![in_account(threaded("b1", "t3", 3, &["INBOX"], true), &b)],
                vec![],
                "1",
            ),
        )
        .unwrap();
        assert_eq!(
            ids(s
                .threads(&mb(&b, "INBOX"), &Listing::default(), 10, 0)
                .unwrap()),
            ["t3"]
        );
        // An account that does not exist cannot hold pins.
        assert!(s.set_pinned(&AccountId("nope".into()), "t1", true).is_err());
    }

    #[test]
    fn a_list_is_sorted_and_filtered_as_asked() {
        let s = store();
        mailboxes(&s);
        let a = account().id;
        let m = |id: &str, date, subject: Option<&str>, size, seen| MessageHeader {
            verified: false,
            subject: subject.map(Into::into),
            size,
            ..threaded(id, id, date, &["INBOX"], seen)
        };
        let all = vec![
            m("nz", 1, Some("Nz"), Some(30), true),
            m("enye", 2, Some("RE: Fwd: Ñandú"), Some(10), false),
            m("arbol", 3, Some("árbol"), None, true),
            m("zeta", 4, Some("Zeta"), Some(20), false),
            m("none", 5, None, Some(5), true),
        ];
        s.apply_page(&a, &page(all, vec![], "1")).unwrap();
        let inbox = mb(&a, "INBOX");
        let list = |listing: Listing| -> Vec<String> {
            let found = s.threads(&inbox, &listing, 10, 0).unwrap();
            assert_eq!(s.message_count(&inbox, &listing).unwrap(), found.len());
            found.into_iter().map(|t| t.id).collect()
        };
        let sorted = |by, reversed| {
            list(Listing {
                by,
                reversed,
                ..Listing::default()
            })
        };
        assert_eq!(
            list(Listing::default()),
            ["none", "zeta", "arbol", "enye", "nz"]
        );
        assert_eq!(
            sorted(SortBy::Date, true),
            ["nz", "enye", "arbol", "zeta", "none"]
        );
        let from = |start, by, reversed| {
            let listing = Listing {
                by,
                reversed,
                start: Some(start),
                ..Listing::default()
            };
            let found = s.threads(&inbox, &listing, 10, 0).unwrap();
            assert_eq!(s.message_count(&inbox, &listing).unwrap(), 5);
            found.into_iter().map(|t| t.id).collect::<Vec<_>>()
        };
        assert_eq!(from(3, SortBy::Date, false), ["enye", "nz"]);
        assert_eq!(from(3, SortBy::Date, true), ["arbol", "zeta", "none"]);
        assert_eq!(from(3, SortBy::Size, false).len(), 5);
        // Without a size or a subject, last in both directions.
        assert_eq!(
            sorted(SortBy::Size, false),
            ["nz", "zeta", "enye", "none", "arbol"]
        );
        assert_eq!(
            sorted(SortBy::Size, true),
            ["none", "enye", "zeta", "nz", "arbol"]
        );
        assert_eq!(
            sorted(SortBy::Subject, false),
            ["arbol", "nz", "enye", "zeta", "none"]
        );
        assert_eq!(
            sorted(SortBy::Subject, true),
            ["zeta", "enye", "nz", "arbol", "none"]
        );

        let file = AttachmentInfo {
            filename: None,
            content_type: "text/plain".into(),
            size: 1,
        };
        for id in ["nz", "zeta"] {
            let key = m(id, 0, None, None, true).key;
            assert!(
                s.save_body(&key, &MessageBody::default(), std::slice::from_ref(&file))
                    .unwrap()
            );
        }
        let filtered = |unread, attachments| {
            list(Listing {
                unread,
                attachments,
                ..Listing::default()
            })
        };
        assert_eq!(filtered(true, false), ["zeta", "enye"]);
        assert_eq!(filtered(false, true), ["zeta", "nz"]);
        assert_eq!(filtered(true, true), ["zeta"]);
        // The pinned ones are filtered too.
        s.set_pinned(&a, "nz", true).unwrap();
        let unread = Listing {
            unread: true,
            ..Listing::default()
        };
        assert!(s.pinned_threads(&inbox, &unread).unwrap().is_empty());
        assert_eq!(
            s.pinned_threads(&inbox, &Listing::default()).unwrap().len(),
            1
        );
    }

    #[test]
    fn a_row_of_the_trash_or_spam_sums_up_only_what_is_there() {
        let s = store();
        mailboxes(&s);
        let a = account().id;
        // The first one was thrown away; the answers stay in the inbox.
        s.apply_page(
            &a,
            &page(
                vec![
                    threaded("m1", "t1", 1, &["TRASH"], true),
                    threaded("m2", "t1", 2, &["INBOX"], false),
                    threaded("m3", "t1", 3, &["INBOX"], true),
                ],
                vec![],
                "1",
            ),
        )
        .unwrap();
        let row = |scope: &Scope| {
            let all = s.threads(scope, &Listing::default(), 10, 0).unwrap();
            assert_eq!(all.len(), 1);
            (all[0].latest.key.id.clone(), all[0].messages, all[0].unread)
        };
        let trash = Scope::Smart(SmartMailbox::Role(MailboxRole::Trash));
        assert_eq!(row(&mb(&a, "TRASH")), ("m1".into(), 1, 0));
        assert_eq!(row(&trash), ("m1".into(), 1, 0));
        assert_eq!(row(&mb(&a, "INBOX")), ("m3".into(), 2, 1));
        // The same messages the reader shows.
        let read = s.thread(&a, "t1", Some(MailboxRole::Trash)).unwrap();
        assert_eq!((read.len(), &*read[0].key.id), (1, "m1"));
    }

    #[test]
    fn the_unread_counters_agree_with_the_list_about_trash_and_spam() {
        let s = store();
        mailboxes(&s);
        let a = account().id;
        // A read message in the inbox and an unread reply that went to the trash.
        s.apply_page(
            &a,
            &page(
                vec![
                    threaded("m1", "t1", 1, &["INBOX"], true),
                    threaded("m2", "t1", 2, &["TRASH"], false),
                ],
                vec![],
                "1",
            ),
        )
        .unwrap();
        let inbox = mb(&a, "INBOX");
        assert_eq!(
            s.threads(&inbox, &Listing::default(), 10, 0).unwrap()[0].unread,
            0
        );
        assert_eq!(s.unread_count(&inbox).unwrap(), 0);
        assert!(
            s.unread_counts(&a)
                .unwrap()
                .iter()
                .all(|(m, n)| m != "INBOX" || *n == 0)
        );
        assert_eq!(
            s.unread_count(&Scope::Smart(SmartMailbox::Unread)).unwrap(),
            0
        );
        assert_eq!(s.message_count(&inbox, &Listing::default()).unwrap(), 1);
        assert_eq!(
            s.message_count(&mb(&a, "TRASH"), &Listing::default())
                .unwrap(),
            1
        );
        // In the trash view the unread message is what counts.
        assert_eq!(s.unread_count(&mb(&a, "TRASH")).unwrap(), 1);
        assert!(
            s.unread_counts(&a)
                .unwrap()
                .contains(&("TRASH".to_string(), 1))
        );
    }

    #[test]
    fn pins_are_bounded_and_validated() {
        let s = store();
        let a = account().id;
        for bad in ["", "a\nb", &"t".repeat(257)] {
            assert!(s.set_pinned(&a, bad, true).is_err(), "{bad:?}");
        }
        for i in 0..MAX_PINNED {
            s.set_pinned(&a, &format!("t{i}"), true).unwrap();
        }
        assert!(s.set_pinned(&a, "one-more", true).is_err());
        // Pinning one that is already pinned, or unpinning, still works when full.
        s.set_pinned(&a, "t0", true).unwrap();
        s.set_pinned(&a, "t0", false).unwrap();
        s.set_pinned(&a, "one-more", true).unwrap();
    }

    #[test]
    fn preferences_are_stored_and_validated() {
        let s = store();
        assert_eq!(s.preference("mailboxes.order").unwrap(), None);
        s.set_preference("mailboxes.order", "[\"INBOX\"]").unwrap();
        s.set_preference("mailboxes.order", "[]").unwrap();
        assert_eq!(
            s.preference("mailboxes.order").unwrap().as_deref(),
            Some("[]")
        );
        for bad in ["", "a b", "a'b", "ñ", &"k".repeat(65)] {
            assert!(s.set_preference(bad, "x").is_err(), "{bad:?}");
        }
        assert!(s.set_preference("big", &"x".repeat(65 << 10)).is_err());
    }

    fn body_of(text: &str) -> MessageBody {
        MessageBody {
            text: Some(text.into()),
            html: None,
        }
    }

    fn info(name: &str, size: usize) -> AttachmentInfo {
        AttachmentInfo {
            filename: Some(name.into()),
            content_type: "application/pdf".into(),
            size,
        }
    }

    #[test]
    fn a_saved_body_comes_back_with_its_attachments_and_can_be_replaced() {
        let s = store();
        let a = account().id;
        s.apply_page(&a, &page(vec![header("m1", 1, &["INBOX"])], vec![], "1"))
            .unwrap();
        let key = header("m1", 1, &[]).key;
        assert_eq!(s.body(&key).unwrap(), None);
        let html = MessageBody {
            text: Some("hola".into()),
            html: Some("<p>hola</p>".into()),
        };
        s.save_body(&key, &html, &[info("a.pdf", 10), info("b.pdf", 20)])
            .unwrap();
        let got = s.body(&key).unwrap().unwrap();
        assert_eq!(got.body, html);
        assert_eq!(got.attachments, [info("a.pdf", 10), info("b.pdf", 20)]);
        assert_eq!(got.header.key, key);
        s.save_body(&key, &body_of("otro"), &[]).unwrap();
        let got = s.body(&key).unwrap().unwrap();
        assert_eq!(got.body, body_of("otro"));
        assert!(got.attachments.is_empty());
        // A message that is not in the local copy is ignored, and a huge body is not kept.
        let unknown = MessageKey {
            account: a.clone(),
            id: "zzz".into(),
        };
        assert!(!s.save_body(&unknown, &body_of("x"), &[]).unwrap());
        assert_eq!(s.body(&unknown).unwrap(), None);
        s.save_body(&key, &body_of(&"x".repeat(MAX_BODY + 1)), &[])
            .unwrap();
        assert_eq!(s.body(&key).unwrap().unwrap().body, body_of("otro"));
    }

    #[test]
    fn search_finds_words_in_bodies_and_keeps_them_through_changes_and_removals() {
        let s = store();
        let a = account().id;
        s.apply_page(
            &a,
            &page(
                vec![
                    with_subject("m1", 1, &["INBOX"], "Asunto"),
                    with_subject("m2", 2, &["INBOX"], "Otro"),
                ],
                vec![],
                "1",
            ),
        )
        .unwrap();
        let key = header("m1", 1, &[]).key;
        s.save_body(&key, &body_of("El presupuesto del trimestre"), &[])
            .unwrap();
        s.save_body(
            &header("m2", 1, &[]).key,
            &MessageBody {
                text: None,
                html: Some(
                    "<style>x{}</style><p>Presupuesto&nbsp;anual</p><script>var secreto</script>"
                        .into(),
                ),
            },
            &[],
        )
        .unwrap();
        assert_eq!(ids(s.search(&a, "presupuesto", 10).unwrap()), ["m2", "m1"]);
        // Words may come from the subject and the body at once.
        assert_eq!(ids(s.search(&a, "asunto trimestre", 10).unwrap()), ["m1"]);
        assert!(s.search(&a, "secreto", 10).unwrap().is_empty());
        // A change to the message (a flag) must not lose its body in the index.
        let seen = MessageHeader {
            verified: false,
            flags: Flags {
                seen: true,
                ..Flags::default()
            },
            ..with_subject("m1", 1, &["INBOX"], "Asunto")
        };
        s.apply_page(&a, &page(vec![seen], vec![], "2")).unwrap();
        assert_eq!(ids(s.search(&a, "trimestre", 10).unwrap()), ["m1"]);
        assert!(s.body(&key).unwrap().is_some());
        s.apply_page(&a, &page(vec![], vec![key], "3")).unwrap();
        assert!(s.search(&a, "trimestre", 10).unwrap().is_empty());
        let rows: i64 = s
            .conn()
            .unwrap()
            .query_row("SELECT count(*) FROM bodies", [], |r| r.get(0))
            .unwrap();
        assert_eq!(rows, 1);
    }

    #[test]
    fn uncached_lists_recent_small_messages_without_a_body_newest_first() {
        let s = store();
        mailboxes(&s);
        let a = account().id;
        let sized = |id: &str, date, boxes: &[&str], size| MessageHeader {
            verified: false,
            size,
            ..header(id, date, boxes)
        };
        s.apply_page(
            &a,
            &page(
                vec![
                    sized("old", 10, &["INBOX"], Some(100)),
                    sized("a", 100, &["INBOX"], Some(100)),
                    sized("b", 200, &["INBOX"], Some(100)),
                    sized("big", 300, &["INBOX"], Some(5_000_000)),
                    sized("unknown", 310, &["INBOX"], None),
                    sized("trashed", 320, &["TRASH"], Some(100)),
                ],
                vec![],
                "1",
            ),
        )
        .unwrap();
        let list = |limit| {
            s.uncached(&a, 50, 1_000_000, limit)
                .unwrap()
                .into_iter()
                .map(|k| k.id)
                .collect::<Vec<_>>()
        };
        assert_eq!(list(10), ["b", "a"]);
        assert_eq!(list(1), ["b"]);
        s.save_body(&header("b", 1, &[]).key, &body_of("x"), &[])
            .unwrap();
        assert_eq!(list(10), ["a"]);
    }

    #[test]
    fn html_becomes_plain_text_for_the_index() {
        assert_eq!(
            html_to_text("<p>Hola &amp; <b>adiós</b></p>")
                .split_whitespace()
                .collect::<Vec<_>>(),
            ["Hola", "&", "adiós"]
        );
        assert_eq!(
            html_to_text("a<script>if (a<b) {}</script>b<STYLE>p{}</STYLE>c")
                .split_whitespace()
                .collect::<Vec<_>>(),
            ["a", "b", "c"]
        );
        assert_eq!(html_to_text("sin cerrar <b").trim(), "sin cerrar");
        assert_eq!(html_to_text("1 < 2 y 3 > 2").trim(), "1 < 2 y 3 > 2");
        assert_eq!(
            html_to_text("a<!-- oculto -->b <script>nunca cierra")
                .split_whitespace()
                .collect::<Vec<_>>(),
            ["a", "b"]
        );
        assert_eq!(
            html_to_text("adi&oacute;s &#xE9; &ntilde; &rsquo;a&rsquo; &desconocida;").trim(),
            "adiós é ñ 'a' &desconocida;"
        );
        // Many tags in a row stay linear (no quadratic rescanning).
        let hostile = "<script>x</script>".repeat(50_000);
        assert!(html_to_text(&hostile).trim().is_empty());
    }

    #[test]
    fn the_bodies_migration_keeps_the_index_working_and_forgets_cursors() {
        let mut conn = connect(":memory:".as_ref()).unwrap();
        for m in &MIGRATIONS[..4] {
            conn.execute_batch(m).unwrap();
        }
        conn.pragma_update(None, "user_version", 4).unwrap();
        conn.execute_batch(
            "INSERT INTO accounts VALUES ('a', 'a@x.com', 'gmail');
             INSERT INTO messages (account, id, refs, subject, sender, to_list, cc_list, date, seen, answered, flagged, draft)
                 VALUES ('a', 'm1', '[]', 'Presupuesto', '[\"Ana\",\"ana@x.com\"]', '[[null,\"luis@y.com\"]]', '[[\"Carla\",\"carla@z.com\"]]', 1, 1, 0, 0, 0);
             INSERT INTO message_search (account, id, subject, sender, recipients) VALUES ('a', 'm1', 'Presupuesto', 'Ana', '');
             INSERT INTO sync_state VALUES ('a', 'changes:5:');",
        )
        .unwrap();
        migrate(&mut conn).unwrap();
        let n = |sql: &str| -> i64 { conn.query_row(sql, [], |r| r.get(0)).unwrap() };
        assert_eq!(
            n("SELECT count(*) FROM message_search WHERE message_search MATCH 'presupuesto'"),
            1
        );
        assert_eq!(n("SELECT count(*) FROM sync_state"), 0);
        for q in ["luis", "carla", "ana"] {
            let sql =
                format!("SELECT count(*) FROM message_search WHERE message_search MATCH '{q}'");
            assert_eq!(n(&sql), 1, "{q}");
        }
        conn.execute("DELETE FROM messages", []).unwrap();
        assert_eq!(n("SELECT count(*) FROM message_search"), 0);
    }

    #[test]
    fn the_rowid_migration_keeps_every_body_with_its_message() {
        let mut conn = connect(":memory:".as_ref()).unwrap();
        for m in &MIGRATIONS[..6] {
            conn.execute_batch(m).unwrap();
        }
        conn.pragma_update(None, "user_version", 6).unwrap();
        // The index in another order, so its old rowids are not those of the messages.
        conn.execute_batch(
            "INSERT INTO accounts (id, email, provider) VALUES ('a', 'a@x.com', 'gmail');
             INSERT INTO messages (account, id, refs, to_list, cc_list, seen, answered, flagged, draft)
                 VALUES ('a', 'm1', '[]', '[]', '[]', 1, 0, 0, 0), ('a', 'm2', '[]', '[]', '[]', 1, 0, 0, 0);
             INSERT INTO message_search (account, id, subject, sender, recipients, body)
                 VALUES ('a', 'm2', 'dos', '', '', 'pera'), ('a', 'm1', 'uno', '', '', 'manzana');",
        )
        .unwrap();
        migrate(&mut conn).unwrap();
        let s = Store {
            conn: Mutex::new(conn),
        };
        let a = AccountId("a".into());
        let found = |q: &str| ids(s.search(&a, q, 10).unwrap());
        assert_eq!(found("manzana"), ["m1"]);
        assert_eq!(found("pera"), ["m2"]);
        let key = MessageKey {
            account: a.clone(),
            id: "m1".into(),
        };
        s.save_body(&key, &body_of("ciruela"), &[]).unwrap();
        assert_eq!(s.body_start(&key, 4).unwrap().as_deref(), Some("ciru"));
        assert_eq!(found("ciruela"), ["m1"]);
        assert!(found("manzana").is_empty());
        s.apply_page(&a, &page(vec![], vec![key], "1")).unwrap();
        assert!(found("uno").is_empty());
        assert_eq!(found("dos"), ["m2"]);
    }

    #[test]
    fn fts5_esta_disponible() {
        let s = store();
        let c = s.conn().unwrap();
        c.execute_batch(
            "CREATE VIRTUAL TABLE t USING fts5(x); INSERT INTO t VALUES ('hola mundo');",
        )
        .unwrap();
        let n: i64 = c
            .query_row("SELECT count(*) FROM t WHERE t MATCH 'mundo'", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(n, 1);
    }

    #[test]
    fn contacts_are_the_frequent_addresses_that_match_without_the_own_or_the_hidden() {
        let s = store();
        let a = account().id;
        s.save_mailboxes(
            &a,
            &[
                Mailbox {
                    id: "INBOX".into(),
                    name: "INBOX".into(),
                    role: Some(MailboxRole::Inbox),
                    color: None,
                },
                Mailbox {
                    id: "SPAM".into(),
                    name: "Spam".into(),
                    role: Some(MailboxRole::Junk),
                    color: None,
                },
            ],
        )
        .unwrap();
        let who = |name: Option<&str>, email: &str| Address {
            name: name.map(String::from),
            email: email.into(),
        };
        let mail = |id: &str, mailbox: &str, from: Address, to: Vec<Address>| {
            let mut h = header(id, 1, &[mailbox]);
            h.from = Some(from);
            h.to = to;
            h
        };
        let me = who(None, "A@example.com");
        s.apply_page(
            &a,
            &page(
                vec![
                    mail(
                        "1",
                        "INBOX",
                        who(Some("Ana"), "ana@x.com"),
                        vec![me.clone()],
                    ),
                    mail(
                        "2",
                        "INBOX",
                        who(Some("Ana"), "ANA@x.com"),
                        vec![me.clone()],
                    ),
                    mail(
                        "3",
                        "INBOX",
                        me.clone(),
                        vec![who(None, "bea@x.com"), who(None, "a_b@x.com")],
                    ),
                    mail("4", "SPAM", who(Some("Ana Spam"), "ana@spam.com"), vec![me]),
                ],
                vec![],
                "1",
            ),
        )
        .unwrap();
        let found = |text: &str| -> Vec<(Option<String>, String)> {
            s.contacts(&a, text, 10)
                .unwrap()
                .into_iter()
                .map(|c| (c.name, c.email))
                .collect()
        };
        assert_eq!(found("an"), [(Some("Ana".into()), "ana@x.com".into())]);
        assert_eq!(found("BEA"), [(None, "bea@x.com".into())]);
        // The own address and what is only in spam stay out; `_` and `%` are not wildcards.
        assert!(found("example").is_empty() && found("spam").is_empty());
        assert_eq!(found("a_b").len(), 1);
        assert!(found("a_c").is_empty() && found("%").is_empty() && found("").is_empty());
        assert_eq!(found("x.com").len(), 3);
        assert_eq!(found("x.com")[0].1, "ana@x.com");
        assert_eq!(s.contacts(&a, "x.com", 2).unwrap().len(), 2);
    }
}
