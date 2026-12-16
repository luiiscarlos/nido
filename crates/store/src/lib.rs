//! Adaptador de almacenamiento: SQLite cifrado con SQLCipher. Implementa `MessageStore`.
//!
//! La clave (256 bits, en hexadecimal) la entrega quien abre la base; la guarda `auth` en el
//! almacén de credenciales del sistema. Los tokens nunca se guardan aquí.

use std::path::Path;
use std::sync::Mutex;

use nido_domain::error::{Error, Result};
use nido_domain::model::{
    Account, AccountId, Address, Change, Flags, Mailbox, MailboxRole, MessageHeader, MessageKey,
    Secret, SyncCursor, SyncPage, ThreadSummary,
};
use nido_domain::ports::MessageStore;
use rusqlite::{Connection, OptionalExtension, Row, params};

/// Migraciones en orden; `PRAGMA user_version` guarda cuántas se han aplicado.
const MIGRATIONS: &[&str] = &[
    include_str!("../migrations/0001_inicial.sql"),
    include_str!("../migrations/0002_search.sql"),
    include_str!("../migrations/0003_threads.sql"),
];

/// Most rows one local query returns.
const MAX_PAGE: usize = 200;

pub struct Store {
    conn: Mutex<Connection>,
}

/// No copia el error original: puede citar SQL o nombres de columnas.
fn db_error(e: rusqlite::Error) -> Error {
    let code = e.sqlite_error_code();
    Error::Storage(format!("fallo de la base de datos ({code:?})"))
}

impl Store {
    /// Abre (o crea) la base cifrada en `path`. Falla si la clave no es la de la base.
    pub fn open(path: &Path, key: &Secret) -> Result<Self> {
        Self::init(Connection::open(path).map_err(db_error)?, key)
    }

    fn init(mut conn: Connection, key: &Secret) -> Result<Self> {
        let hex = key.expose();
        // La clave se interpola en el PRAGMA: solo se admite hexadecimal de 256 bits.
        if hex.len() != 64 || !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(Error::Storage("la clave de la base no es válida".into()));
        }
        conn.execute_batch(&format!("PRAGMA key = \"x'{hex}'\";"))
            .map_err(db_error)?;
        // Con clave incorrecta, la primera lectura falla.
        conn.execute_batch("PRAGMA foreign_keys = ON; PRAGMA temp_store = MEMORY;")
            .and_then(|()| conn.query_row("SELECT count(*) FROM sqlite_master", [], |_| Ok(())))
            .map_err(|_| Error::Storage("no se puede abrir la base (¿clave incorrecta?)".into()))?;
        migrate(&mut conn)?;
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    fn conn(&self) -> Result<std::sync::MutexGuard<'_, Connection>> {
        self.conn
            .lock()
            .map_err(|_| Error::Storage("la base quedó en un estado inconsistente".into()))
    }
}

fn migrate(conn: &mut Connection) -> Result<()> {
    let done: i64 = conn
        .query_row("PRAGMA user_version", [], |r| r.get(0))
        .map_err(db_error)?;
    let done = usize::try_from(done).unwrap_or(usize::MAX);
    if done > MIGRATIONS.len() {
        return Err(Error::Storage(
            "la base es de una versión más nueva de nido".into(),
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

/// Turns what the user typed into an FTS5 query: every word is quoted (so no operator or syntax
/// from the input gets through) and matches by prefix; all words must match. `None` if nothing
/// searchable is left.
fn fts_query(text: &str) -> Option<String> {
    let words: Vec<_> = text
        .split_whitespace()
        .map(|w| w.replace('"', ""))
        .filter(|w| w.chars().any(char::is_alphanumeric))
        .map(|w| format!("\"{w}\"*"))
        .collect();
    (!words.is_empty()).then(|| words.join(" "))
}

fn corrupt() -> Error {
    Error::Storage("datos locales con formato inesperado".into())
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
) -> rusqlite::Result<(MessageHeader, [String; 4])> {
    // Los JSON se devuelven en bruto y se interpretan fuera, para poder usar `Error` propio.
    let header = MessageHeader {
        key: MessageKey {
            account: account.clone(),
            id: row.get("id")?,
        },
        mailboxes: vec![],
        message_id: row.get("message_id")?,
        references: vec![],
        subject: row.get("subject")?,
        from: None,
        to: vec![],
        cc: vec![],
        date: row.get("date")?,
        thread_id: row.get("thread_id")?,
        snippet: row.get("snippet")?,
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
                "INSERT INTO mailboxes (account, id, name, role) VALUES (?1, ?2, ?3, ?4)",
                params![account.0, m.id, m.name, m.role.map(role_to_str)],
            )
            .map_err(db_error)?;
        }
        tx.commit().map_err(db_error)
    }

    fn mailboxes(&self, account: &AccountId) -> Result<Vec<Mailbox>> {
        let conn = self.conn()?;
        let mut stmt = conn
            .prepare("SELECT id, name, role FROM mailboxes WHERE account = ?1 ORDER BY name")
            .map_err(db_error)?;
        stmt.query_map([&account.0], |r| {
            Ok(Mailbox {
                id: r.get(0)?,
                name: r.get(1)?,
                role: r
                    .get::<_, Option<String>>(2)?
                    .as_deref()
                    .and_then(role_from_str),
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
                "la página contiene mensajes de otra cuenta".into(),
            ));
        }
        let mut conn = self.conn()?;
        let tx = conn.transaction().map_err(db_error)?;
        for h in &page.changed {
            let json = |list: &[Address]| {
                serde_json::Value::Array(list.iter().map(address_json).collect()).to_string()
            };
            tx.execute(
                "INSERT INTO messages (account, id, message_id, refs, subject, sender, to_list,
                    cc_list, date, seen, answered, flagged, draft, thread_id, snippet)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)
                 ON CONFLICT(account, id) DO UPDATE SET
                    message_id = ?3, refs = ?4, subject = ?5, sender = ?6, to_list = ?7,
                    cc_list = ?8, date = ?9, seen = ?10, answered = ?11, flagged = ?12, draft = ?13,
                    thread_id = ?14, snippet = ?15",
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
                ],
            )
            .map_err(db_error)?;
            tx.execute(
                "DELETE FROM message_search WHERE account = ?1 AND id = ?2",
                params![account.0, h.key.id],
            )
            .map_err(db_error)?;
            tx.execute(
                "INSERT INTO message_search (account, id, subject, sender, recipients)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![
                    account.0,
                    h.key.id,
                    h.subject.as_deref().unwrap_or(""),
                    address_text(&h.from),
                    address_text(h.to.iter().chain(&h.cc)),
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
        account: &AccountId,
        mailbox: &str,
        limit: usize,
        offset: usize,
    ) -> Result<Vec<ThreadSummary>> {
        let conn = self.conn()?;
        // In the trash or spam views, trashed messages are what the user came to see.
        let hide = !is_hidden_mailbox(&conn, account, mailbox)?;
        let ids: Vec<String> = conn
            .prepare(&format!(
                "SELECT COALESCE(m.thread_id, m.id) AS tid FROM messages m
                 JOIN message_mailboxes mm ON mm.account = m.account AND mm.message = m.id
                 WHERE m.account = ?1 AND mm.mailbox = ?2 {}
                 GROUP BY tid ORDER BY MAX(m.date) DESC, tid
                 LIMIT ?3 OFFSET ?4",
                hidden_clause(hide)
            ))
            .and_then(|mut stmt| {
                stmt.query_map(
                    params![account.0, mailbox, page_size(limit), skip(offset)],
                    |r| r.get(0),
                )
                .and_then(Iterator::collect)
            })
            .map_err(db_error)?;
        let mut threads = Vec::new();
        for id in ids {
            let messages = load_thread(&conn, account, &id, hide)?;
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

    fn thread(&self, account: &AccountId, id: &str) -> Result<Vec<MessageHeader>> {
        load_thread(&*self.conn()?, account, id, true)
    }

    fn unread_counts(&self, account: &AccountId) -> Result<Vec<(String, usize)>> {
        let conn = self.conn()?;
        let mut stmt = conn
            .prepare(
                "SELECT mm.mailbox, COUNT(DISTINCT COALESCE(m.thread_id, m.id)) FROM messages m
                 JOIN message_mailboxes mm ON mm.account = m.account AND mm.message = m.id
                 WHERE m.account = ?1 AND EXISTS (
                     SELECT 1 FROM messages u
                     WHERE u.account = m.account AND u.seen = 0 AND u.draft = 0
                       AND COALESCE(u.thread_id, u.id) = COALESCE(m.thread_id, m.id))
                 GROUP BY mm.mailbox ORDER BY mm.mailbox",
            )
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
        let Some(query) = fts_query(query) else {
            return Ok(vec![]);
        };
        let limit = page_size(limit);
        self.query(
            account,
            "SELECT m.* FROM message_search
             JOIN messages m ON m.account = message_search.account AND m.id = message_search.id
             WHERE message_search MATCH ?2 AND message_search.account = ?1
               AND NOT EXISTS (
                   SELECT 1 FROM message_mailboxes mm
                   JOIN mailboxes b ON b.account = mm.account AND b.id = mm.mailbox
                   WHERE mm.account = m.account AND mm.message = m.id
                     AND b.role IN ('trash', 'junk'))
             ORDER BY m.date DESC, m.id
             LIMIT ?3",
            params![account.0, query, limit],
        )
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

/// Whether `mailbox` is the trash or spam of the account.
fn is_hidden_mailbox(conn: &Connection, account: &AccountId, mailbox: &str) -> Result<bool> {
    conn.query_row(
        "SELECT role IN ('trash', 'junk') FROM mailboxes WHERE account = ?1 AND id = ?2",
        params![account.0, mailbox],
        |r| r.get::<_, Option<bool>>(0),
    )
    .optional()
    .map(|r| r.flatten().unwrap_or(false))
    .map_err(db_error)
}

/// SQL that leaves out the messages (`m`) that are in the trash or spam, if `hide`.
fn hidden_clause(hide: bool) -> &'static str {
    if hide {
        "AND NOT EXISTS (
             SELECT 1 FROM message_mailboxes hm
             JOIN mailboxes hb ON hb.account = hm.account AND hb.id = hm.mailbox
             WHERE hm.account = m.account AND hm.message = m.id AND hb.role IN ('trash', 'junk'))"
    } else {
        ""
    }
}

/// Messages of a conversation, oldest first. `hide` leaves out trash and spam.
fn load_thread(
    conn: &Connection,
    account: &AccountId,
    id: &str,
    hide: bool,
) -> Result<Vec<MessageHeader>> {
    let hidden = hidden_clause(hide);
    load(
        conn,
        account,
        &format!(
            "SELECT m.* FROM messages m
             WHERE m.account = ?1 AND COALESCE(m.thread_id, m.id) = ?2 {hidden}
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
        .map(|(mut h, [refs, from, to, cc])| {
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
            Ok(h)
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const KEY: &str = "2dd29ca851e7b56e4697b0e1f08507293d761a05ce4d1b628663f411a8086d99";

    fn store() -> Store {
        let s = Store::init(Connection::open_in_memory().unwrap(), &Secret::new(KEY)).unwrap();
        s.save_account(&account()).unwrap();
        s
    }

    fn account() -> Account {
        Account {
            id: AccountId("gmail:a@example.com".into()),
            email: "a@example.com".into(),
            provider: "gmail".into(),
        }
    }

    fn header(id: &str, date: i64, mailboxes: &[&str]) -> MessageHeader {
        MessageHeader {
            thread_id: None,
            snippet: Some("Extracto".into()),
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
        };
        let custom = Mailbox {
            id: "L1".into(),
            name: "Trabajo".into(),
            role: None,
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
            let r = Store::init(Connection::open_in_memory().unwrap(), &Secret::new(k));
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
                },
                Mailbox {
                    id: "TRASH".into(),
                    name: "Trash".into(),
                    role: Some(MailboxRole::Trash),
                },
                Mailbox {
                    id: "SPAM".into(),
                    name: "Spam".into(),
                    role: Some(MailboxRole::Junk),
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
        let mut conn = Connection::open_in_memory().unwrap();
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

    fn mailboxes(s: &Store) {
        let m = |id: &str, role| Mailbox {
            id: id.into(),
            name: id.into(),
            role,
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
                        thread_id: None,
                        ..threaded("solo", "", 2, &["INBOX"], false)
                    },
                ],
                vec![],
                "1",
            ),
        )
        .unwrap();
        let t = s.threads(&a, "INBOX", 10, 0).unwrap();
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
        assert_eq!(s.threads(&a, "INBOX", 1, 1).unwrap()[0].id, "tb");
        // In the trash view, trashed messages are the point.
        assert_eq!(s.threads(&a, "TRASH", 10, 0).unwrap()[0].id, "tc");
        assert_eq!(ids(s.thread(&a, "ta").unwrap()), ["a1", "a2", "a3"]);
        assert_eq!(ids(s.thread(&a, "solo").unwrap()), ["solo"]);
        assert!(s.thread(&a, "nope").unwrap().is_empty());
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
    fn a_conversation_is_unread_if_any_message_is_wherever_it_is() {
        let s = store();
        mailboxes(&s);
        let a = account().id;
        let read = threaded("d1", "td", 5, &["INBOX"], true);
        let unread = threaded("d2", "td", 6, &["SENT"], false);
        s.apply_page(&a, &page(vec![read, unread], vec![], "1"))
            .unwrap();
        let counts = s.unread_counts(&a).unwrap();
        assert_eq!(counts, [("INBOX".to_string(), 1), ("SENT".to_string(), 1)]);
        // The list agrees with the counter.
        assert_eq!(s.threads(&a, "INBOX", 10, 0).unwrap()[0].unread, 1);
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
        let h = &s.thread(&a, "ta").unwrap()[0];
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
        let h = &s.thread(&a, "ta").unwrap()[0];
        assert!(!h.flags.seen && h.flags.flagged);
        s.apply_trash(&key, "TRASH").unwrap();
        assert_eq!(s.thread(&a, "ta").unwrap().len(), 0);
        assert_eq!(
            s.threads(&a, "TRASH", 10, 0).unwrap()[0].latest.mailboxes,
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
        let mut conn = Connection::open_in_memory().unwrap();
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
}
