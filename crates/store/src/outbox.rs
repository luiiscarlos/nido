//! The outbox: whole messages, with their attachments, until they are sent.

use nido_domain::error::Result;
use nido_domain::model::{
    AccountId, Delivery, Held, MessageBody, OutgoingAttachment, OutgoingMessage, Queued, Waiting,
};
use nido_domain::ports::Outbox;
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};

use crate::{Store, address_from_json, address_json, corrupt, db_error};

fn held_str(held: Held) -> &'static str {
    match held {
        Held::Rejected => "rejected",
        Held::DraftGone => "draft_gone",
        Held::Editing => "editing",
        Held::Undo => "undo",
    }
}

fn held_from(text: &str) -> Result<Held> {
    [Held::Rejected, Held::DraftGone, Held::Editing, Held::Undo]
        .into_iter()
        .find(|h| held_str(*h) == text)
        .ok_or_else(corrupt)
}

fn message_json(m: &OutgoingMessage) -> Value {
    let list = |all: &[_]| all.iter().map(address_json).collect::<Vec<_>>();
    json!({
        "from": address_json(&m.from),
        "to": list(&m.to),
        "cc": list(&m.cc),
        "bcc": list(&m.bcc),
        "reply_to": list(&m.reply_to),
        "subject": m.subject,
        "text": m.body.text,
        "html": m.body.html,
        "in_reply_to": m.in_reply_to,
        "references": m.references,
        "thread_id": m.thread_id,
    })
}

fn message_from(v: &Value, attachments: Vec<OutgoingAttachment>) -> Option<OutgoingMessage> {
    let text = |key: &str| v[key].as_str().map(String::from);
    let list = |key: &str| {
        v[key]
            .as_array()?
            .iter()
            .map(address_from_json)
            .collect::<Option<Vec<_>>>()
    };
    // Missing in what was kept before Reply-To could be written; if it is there, it must be right.
    let reply_to = match v.get("reply_to") {
        None => vec![],
        Some(_) => list("reply_to")?,
    };
    let references = v["references"].as_array()?.iter();
    Some(OutgoingMessage {
        from: address_from_json(&v["from"])?,
        to: list("to")?,
        cc: list("cc")?,
        bcc: list("bcc")?,
        reply_to,
        subject: text("subject")?,
        body: MessageBody {
            text: text("text"),
            html: text("html"),
        },
        in_reply_to: text("in_reply_to"),
        references: references
            .map(|r| r.as_str().map(String::from))
            .collect::<Option<_>>()?,
        thread_id: text("thread_id"),
        attachments,
    })
}

const COLUMNS: &str = "id, account, message, draft, tried, held, queued_at";

/// A row of `COLUMNS`, with the message still as JSON.
struct Row {
    id: i64,
    account: String,
    message: String,
    draft: Option<String>,
    tried: bool,
    held: Option<String>,
    date: Option<i64>,
}

impl Row {
    fn read(r: &rusqlite::Row) -> rusqlite::Result<Self> {
        Ok(Self {
            id: r.get(0)?,
            account: r.get(1)?,
            message: r.get(2)?,
            draft: r.get(3)?,
            tried: r.get(4)?,
            held: r.get(5)?,
            date: r.get(6)?,
        })
    }

    fn message(&self, attachments: Vec<OutgoingAttachment>) -> Result<OutgoingMessage> {
        let message = serde_json::from_str(&self.message).map_err(|_| corrupt())?;
        message_from(&message, attachments).ok_or_else(corrupt)
    }

    fn delivery(&self) -> Result<Delivery> {
        Ok(Delivery {
            draft: self.draft.clone(),
            tried: self.tried,
            held: self.held.as_deref().map(held_from).transpose()?,
        })
    }

    fn whole(self, conn: &Connection) -> Result<Queued> {
        let attachments = conn
            .prepare(
                "SELECT filename, content_type, data, content_id FROM outbox_files
                 WHERE item = ?1 ORDER BY position",
            )
            .and_then(|mut s| {
                s.query_map([self.id], |r| {
                    Ok(OutgoingAttachment {
                        filename: r.get(0)?,
                        content_type: r.get(1)?,
                        data: r.get(2)?,
                        content_id: r.get(3)?,
                    })
                })?
                .collect()
            })
            .map_err(db_error)?;
        Ok(Queued {
            id: self.id,
            message: self.message(attachments)?,
            delivery: self.delivery()?,
        })
    }
}

impl Outbox for Store {
    fn enqueue(
        &self,
        account: &AccountId,
        message: &OutgoingMessage,
        draft: Option<&str>,
    ) -> Result<i64> {
        let mut conn = self.conn()?;
        let tx = conn.transaction().map_err(db_error)?;
        tx.execute(
            "INSERT INTO outbox (account, message, draft, queued_at)
             VALUES (?1, ?2, ?3, unixepoch())",
            params![account.0, message_json(message).to_string(), draft],
        )
        .map_err(db_error)?;
        let id = tx.last_insert_rowid();
        for (position, file) in message.attachments.iter().enumerate() {
            tx.execute(
                "INSERT INTO outbox_files (item, position, filename, content_type, data, content_id)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    id,
                    position as i64,
                    file.filename,
                    file.content_type,
                    file.data,
                    file.content_id
                ],
            )
            .map_err(db_error)?;
        }
        tx.commit().map_err(db_error)?;
        Ok(id)
    }

    fn next_queued(&self, account: &AccountId, after: i64) -> Result<Option<Queued>> {
        let conn = self.conn()?;
        conn.query_row(
            &format!(
                "SELECT {COLUMNS} FROM outbox
                 WHERE account = ?1 AND id > ?2 AND held IS NULL ORDER BY id LIMIT 1"
            ),
            params![account.0, after],
            Row::read,
        )
        .optional()
        .map_err(db_error)?
        .map(|row| row.whole(&conn))
        .transpose()
    }

    fn queued(&self, id: i64) -> Result<Option<Queued>> {
        let conn = self.conn()?;
        conn.query_row(
            &format!("SELECT {COLUMNS} FROM outbox WHERE id = ?1"),
            [id],
            Row::read,
        )
        .optional()
        .map_err(db_error)?
        .map(|row| row.whole(&conn))
        .transpose()
    }

    fn waiting(&self) -> Result<Vec<Waiting>> {
        let rows: Vec<Row> = self
            .conn()?
            .prepare(&format!("SELECT {COLUMNS} FROM outbox ORDER BY id"))
            .and_then(|mut s| s.query_map([], Row::read)?.collect())
            .map_err(db_error)?;
        rows.into_iter()
            .map(|row| {
                let message = row.message(vec![])?;
                Ok(Waiting {
                    delivery: row.delivery()?,
                    id: row.id,
                    account: AccountId(row.account),
                    to: message.to,
                    subject: message.subject,
                    date: row.date,
                })
            })
            .collect()
    }

    fn set_delivery(&self, id: i64, delivery: &Delivery) -> Result<()> {
        self.conn()?
            .execute(
                "UPDATE outbox SET draft = ?2, tried = ?3, held = ?4 WHERE id = ?1",
                params![
                    id,
                    delivery.draft,
                    delivery.tried,
                    delivery.held.map(held_str)
                ],
            )
            .map(drop)
            .map_err(db_error)
    }

    fn dequeue(&self, id: i64) -> Result<()> {
        self.conn()?
            .execute("DELETE FROM outbox WHERE id = ?1", [id])
            .map(drop)
            .map_err(db_error)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::{account, store};
    use nido_domain::model::Address;

    #[test]
    fn a_message_kept_before_reply_to_existed_is_still_read() {
        let mut json = message_json(&message("viejo"));
        assert_eq!(json["reply_to"].as_array().map(Vec::len), Some(1));
        json.as_object_mut().unwrap().remove("reply_to");
        let m = message_from(&json, vec![]).unwrap();
        assert!(m.reply_to.is_empty());
        assert_eq!(m.subject, "viejo");
    }

    fn message(subject: &str) -> OutgoingMessage {
        let who = |name: Option<&str>, email: &str| Address {
            name: name.map(Into::into),
            email: email.into(),
        };
        OutgoingMessage {
            from: who(Some("Ána"), "a@example.com"),
            to: vec![who(None, "b@example.com")],
            cc: vec![who(None, "c@example.com")],
            bcc: vec![who(None, "d@example.com")],
            reply_to: vec![who(None, "r@example.com")],
            subject: subject.into(),
            body: MessageBody {
                text: Some("línea\n\"dos\"".into()),
                html: None,
            },
            in_reply_to: Some("<x@y>".into()),
            references: vec!["<w@y>".into(), "<x@y>".into()],
            thread_id: Some("t1".into()),
            attachments: ["uno", "dos"]
                .map(|name| OutgoingAttachment {
                    filename: name.into(),
                    content_type: "text/plain".into(),
                    data: vec![0, 255, 10],
                    // One goes inside the message and the other is a file.
                    content_id: (name == "dos").then(|| "pic@nido".into()),
                })
                .into(),
        }
    }

    #[test]
    fn a_message_comes_back_whole_and_in_order() {
        let s = store();
        let a = account().id;
        let first = s.enqueue(&a, &message("one"), Some("r-1")).unwrap();
        s.enqueue(&a, &message("two"), None).unwrap();
        let one = s.next_queued(&a, 0).unwrap().unwrap();
        assert_eq!((one.id, &one.message), (first, &message("one")));
        assert_eq!(one.delivery.draft.as_deref(), Some("r-1"));
        let two = s.next_queued(&a, first).unwrap().unwrap();
        assert_eq!(two.message.subject, "two");
        assert_eq!(s.next_queued(&a, two.id).unwrap(), None);
    }

    #[test]
    fn what_was_tried_is_kept_and_what_is_held_is_skipped() {
        let s = store();
        let a = account().id;
        let id = s.enqueue(&a, &message("one"), None).unwrap();
        let mut delivery = Delivery {
            draft: Some("r-1".into()),
            tried: true,
            held: None,
        };
        s.set_delivery(id, &delivery).unwrap();
        assert_eq!(s.next_queued(&a, 0).unwrap().unwrap().delivery, delivery);
        delivery.held = Some(Held::DraftGone);
        s.set_delivery(id, &delivery).unwrap();
        assert_eq!(s.next_queued(&a, 0).unwrap(), None);
        assert_eq!(s.queued(id).unwrap().unwrap().delivery, delivery);
        delivery.held = Some(Held::Undo);
        s.set_delivery(id, &delivery).unwrap();
        assert_eq!(s.queued(id).unwrap().unwrap().delivery, delivery);
        delivery.held = Some(Held::Editing);
        s.set_delivery(id, &delivery).unwrap();
        let listed = s.waiting().unwrap().remove(0);
        assert!(listed.id == id && listed.account == a && listed.delivery == delivery);
        assert!(listed.subject == "one" && listed.to == message("one").to);
        assert!(listed.date.is_some_and(|d| d > 1_700_000_000));
        assert!(s.queued(id + 1).unwrap().is_none());
    }

    #[test]
    fn nothing_is_left_once_sent_or_without_the_account() {
        let s = store();
        let a = account().id;
        let files = || -> i64 {
            let conn = s.conn().unwrap();
            conn.query_row("SELECT count(*) FROM outbox_files", [], |r| r.get(0))
                .unwrap()
        };
        let id = s.enqueue(&a, &message("one"), None).unwrap();
        s.enqueue(&a, &message("two"), None).unwrap();
        s.dequeue(id).unwrap();
        assert_eq!(files(), 2);
        s.remove_account(&a).unwrap();
        assert_eq!(files(), 0);
        assert_eq!(s.next_queued(&a, 0).unwrap(), None);
    }
}
