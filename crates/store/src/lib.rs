//! Adaptador de almacenamiento: SQLite cifrado con SQLCipher. Implementa `MessageStore`.
//!
//! La clave (256 bits, en hexadecimal) la entrega quien abre la base; la guarda `auth` en el
//! almacén de credenciales del sistema. Los tokens nunca se guardan aquí.

use std::path::Path;
use std::sync::Mutex;

use nido_domain::error::{Error, Result};
use nido_domain::model::{
    Account, AccountId, Address, Flags, Mailbox, MailboxRole, MessageHeader, MessageKey, Secret,
    SyncCursor, SyncPage,
};
use nido_domain::ports::MessageStore;
use rusqlite::{Connection, OptionalExtension, Row, params};

/// Migraciones en orden; `PRAGMA user_version` guarda cuántas se han aplicado.
const MIGRATIONS: &[&str] = &[include_str!("../migrations/0001_inicial.sql")];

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
                    cc_list, date, seen, answered, flagged, draft)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
                 ON CONFLICT(account, id) DO UPDATE SET
                    message_id = ?3, refs = ?4, subject = ?5, sender = ?6, to_list = ?7,
                    cc_list = ?8, date = ?9, seen = ?10, answered = ?11, flagged = ?12, draft = ?13",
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

    fn headers(&self, account: &AccountId, mailbox: &str) -> Result<Vec<MessageHeader>> {
        let conn = self.conn()?;
        let mut stmt = conn
            .prepare(
                "SELECT m.* FROM messages m
                 JOIN message_mailboxes mm ON mm.account = m.account AND mm.message = m.id
                 WHERE m.account = ?1 AND mm.mailbox = ?2
                 ORDER BY m.date DESC, m.id",
            )
            .map_err(db_error)?;
        let rows = stmt
            .query_map(params![account.0, mailbox], |r| header_from_row(account, r))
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
            s.headers(&account().id, "INBOX").unwrap(),
            vec![b, a.clone()]
        );
        assert_eq!(s.headers(&account().id, "STARRED").unwrap(), vec![a]);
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
        assert!(s.headers(&id, "INBOX").unwrap().is_empty());
        assert_eq!(s.headers(&id, "ARCHIVE").unwrap(), vec![a]);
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
        assert!(s.headers(&id, "INBOX").is_err());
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
