//! The outbox: whole messages, with their attachments, until they are sent.

use nido_domain::error::Result;
use nido_domain::model::{
    AccountId, Delivery, Held, MessageBody, OutgoingAttachment, OutgoingMessage, Queued,
};
use nido_domain::ports::Outbox;
use rusqlite::{OptionalExtension, params};
use serde_json::{Value, json};

use crate::{Store, address_from_json, address_json, corrupt, db_error};

fn held_str(held: Held) -> &'static str {
    match held {
        Held::Rejected => "rejected",
        Held::DraftGone => "draft_gone",
    }
}

fn held_from(text: &str) -> Result<Held> {
    [Held::Rejected, Held::DraftGone]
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
    let references = v["references"].as_array()?.iter();
    Some(OutgoingMessage {
        from: address_from_json(&v["from"])?,
        to: list("to")?,
        cc: list("cc")?,
        bcc: list("bcc")?,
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
            "INSERT INTO outbox (account, message, draft) VALUES (?1, ?2, ?3)",
            params![account.0, message_json(message).to_string(), draft],
        )
        .map_err(db_error)?;
        let id = tx.last_insert_rowid();
        for (position, file) in message.attachments.iter().enumerate() {
            tx.execute(
                "INSERT INTO outbox_files (item, position, filename, content_type, data)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![
                    id,
                    position as i64,
                    file.filename,
                    file.content_type,
                    file.data
                ],
            )
            .map_err(db_error)?;
        }
        tx.commit().map_err(db_error)?;
        Ok(id)
    }

    fn next_queued(&self, account: &AccountId, after: i64) -> Result<Option<Queued>> {
        let conn = self.conn()?;
        let row = conn
            .query_row(
                "SELECT id, message, draft, tried, held FROM outbox
                 WHERE account = ?1 AND id > ?2 AND held IS NULL ORDER BY id LIMIT 1",
                params![account.0, after],
                |r| {
                    Ok((
                        r.get::<_, i64>(0)?,
                        r.get::<_, String>(1)?,
                        r.get(2)?,
                        r.get(3)?,
                        r.get::<_, Option<String>>(4)?,
                    ))
                },
            )
            .optional()
            .map_err(db_error)?;
        let Some((id, message, draft, tried, held)) = row else {
            return Ok(None);
        };
        let attachments = conn
            .prepare(
                "SELECT filename, content_type, data FROM outbox_files
                 WHERE item = ?1 ORDER BY position",
            )
            .and_then(|mut s| {
                s.query_map([id], |r| {
                    Ok(OutgoingAttachment {
                        filename: r.get(0)?,
                        content_type: r.get(1)?,
                        data: r.get(2)?,
                    })
                })?
                .collect()
            })
            .map_err(db_error)?;
        let message = serde_json::from_str(&message).map_err(|_| corrupt())?;
        Ok(Some(Queued {
            id,
            message: message_from(&message, attachments).ok_or_else(corrupt)?,
            delivery: Delivery {
                draft,
                tried,
                held: held.as_deref().map(held_from).transpose()?,
            },
        }))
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
