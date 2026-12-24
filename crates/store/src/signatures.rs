//! Signatures, several per account.

use nido_domain::error::{Error, Result};
use nido_domain::model::{AccountId, Signature, SignatureImage, SignatureTemplate};
use nido_domain::ports::{SignatureTemplates, Signatures};
use rusqlite::{OptionalExtension, Row, params};

use crate::{Store, db_error};

/// Longest name, in characters, and biggest signature (its HTML), in bytes.
const MAX_NAME: usize = 100;
const MAX_HTML: usize = 64 << 10;
/// Most signatures one account keeps.
const MAX_PER_ACCOUNT: i64 = 30;
/// The biggest picture, in bytes. The use case that checks it asks for less.
const MAX_IMAGE: usize = 512 << 10;
/// What is read of a signature: the picture is not, only whether there is one.
const COLUMNS: &str = "id, name, html, is_default, image IS NOT NULL";

fn signature_from(row: &Row<'_>) -> rusqlite::Result<Signature> {
    Ok(Signature {
        id: row.get(0)?,
        name: row.get(1)?,
        html: row.get(2)?,
        default: row.get(3)?,
        image: row.get(4)?,
    })
}

fn refused(what: &str) -> Error {
    Error::Storage(format!("invalid signature: {what}"))
}

impl Signatures for Store {
    fn signatures(&self, account: &AccountId) -> Result<Vec<Signature>> {
        let conn = self.conn()?;
        let mut stmt = conn
            .prepare(&format!(
                "SELECT {COLUMNS} FROM signatures WHERE account = ?1 ORDER BY id"
            ))
            .map_err(db_error)?;
        stmt.query_map([&account.0], signature_from)
            .and_then(Iterator::collect)
            .map_err(db_error)
    }

    fn signature(&self, account: &AccountId, id: i64) -> Result<Option<Signature>> {
        self.conn()?
            .query_row(
                &format!("SELECT {COLUMNS} FROM signatures WHERE account = ?1 AND id = ?2"),
                params![account.0, id],
                signature_from,
            )
            .optional()
            .map_err(db_error)
    }

    fn save_signature(
        &self,
        account: &AccountId,
        id: Option<i64>,
        name: &str,
        html: &str,
    ) -> Result<i64> {
        if name.trim().is_empty() || name.chars().count() > MAX_NAME {
            return Err(refused("name"));
        }
        if html.len() > MAX_HTML {
            return Err(refused("too big"));
        }
        let mut conn = self.conn()?;
        let tx = conn.transaction().map_err(db_error)?;
        let id = match id {
            Some(id) => {
                let n = tx
                    .execute(
                        "UPDATE signatures SET name = ?3, html = ?4 WHERE account = ?1 AND id = ?2",
                        params![account.0, id, name, html],
                    )
                    .map_err(db_error)?;
                if n == 0 {
                    return Err(Error::NotFound);
                }
                id
            }
            None => {
                let have: i64 = tx
                    .query_row(
                        "SELECT count(*) FROM signatures WHERE account = ?1",
                        [&account.0],
                        |r| r.get(0),
                    )
                    .map_err(db_error)?;
                if have >= MAX_PER_ACCOUNT {
                    return Err(refused("too many"));
                }
                tx.execute(
                    "INSERT INTO signatures (account, name, html, is_default) VALUES (?1, ?2, ?3, ?4)",
                    params![account.0, name, html, have == 0],
                )
                .map_err(db_error)?;
                tx.last_insert_rowid()
            }
        };
        tx.commit().map_err(db_error)?;
        Ok(id)
    }

    fn delete_signature(&self, account: &AccountId, id: i64) -> Result<()> {
        self.conn()?
            .execute(
                "DELETE FROM signatures WHERE account = ?1 AND id = ?2",
                params![account.0, id],
            )
            .map(drop)
            .map_err(db_error)
    }

    fn set_default_signature(&self, account: &AccountId, id: Option<i64>) -> Result<()> {
        let mut conn = self.conn()?;
        let tx = conn.transaction().map_err(db_error)?;
        // First off, so that the unique index never sees two.
        tx.execute(
            "UPDATE signatures SET is_default = 0 WHERE account = ?1",
            [&account.0],
        )
        .map_err(db_error)?;
        if let Some(id) = id {
            let n = tx
                .execute(
                    "UPDATE signatures SET is_default = 1 WHERE account = ?1 AND id = ?2",
                    params![account.0, id],
                )
                .map_err(db_error)?;
            if n == 0 {
                // Rolled back with the transaction: the old default stays.
                return Err(Error::NotFound);
            }
        }
        tx.commit().map_err(db_error)
    }

    fn signature_image(&self, account: &AccountId, id: i64) -> Result<Option<SignatureImage>> {
        let found: Option<(Option<String>, Option<Vec<u8>>)> = self
            .conn()?
            .query_row(
                "SELECT image_type, image FROM signatures WHERE account = ?1 AND id = ?2",
                params![account.0, id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(db_error)?;
        Ok(match found {
            Some((Some(content_type), Some(data))) => Some(SignatureImage { content_type, data }),
            _ => None,
        })
    }

    fn set_signature_image(
        &self,
        account: &AccountId,
        id: i64,
        image: Option<&SignatureImage>,
    ) -> Result<()> {
        if image.is_some_and(|i| i.data.is_empty() || i.data.len() > MAX_IMAGE) {
            return Err(refused("picture size"));
        }
        let n = self
            .conn()?
            .execute(
                "UPDATE signatures SET image_type = ?3, image = ?4 WHERE account = ?1 AND id = ?2",
                params![
                    account.0,
                    id,
                    image.map(|i| i.content_type.as_str()),
                    image.map(|i| i.data.as_slice())
                ],
            )
            .map_err(db_error)?;
        if n == 0 {
            return Err(Error::NotFound);
        }
        Ok(())
    }
}

/// Most designs one account keeps.
const MAX_TEMPLATES: i64 = 30;

impl SignatureTemplates for Store {
    fn signature_templates(&self, account: &AccountId) -> Result<Vec<SignatureTemplate>> {
        let conn = self.conn()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, name, html FROM signature_templates WHERE account = ?1 ORDER BY id",
            )
            .map_err(db_error)?;
        stmt.query_map([&account.0], |r| {
            Ok(SignatureTemplate {
                id: r.get(0)?,
                name: r.get(1)?,
                html: r.get(2)?,
            })
        })
        .and_then(Iterator::collect)
        .map_err(db_error)
    }

    fn save_signature_template(&self, account: &AccountId, name: &str, html: &str) -> Result<i64> {
        if name.trim().is_empty() || name.chars().count() > MAX_NAME {
            return Err(refused("name"));
        }
        if html.len() > MAX_HTML {
            return Err(refused("too big"));
        }
        let mut conn = self.conn()?;
        let tx = conn.transaction().map_err(db_error)?;
        let have: i64 = tx
            .query_row(
                "SELECT count(*) FROM signature_templates WHERE account = ?1",
                [&account.0],
                |r| r.get(0),
            )
            .map_err(db_error)?;
        if have >= MAX_TEMPLATES {
            return Err(refused("too many"));
        }
        tx.execute(
            "INSERT INTO signature_templates (account, name, html) VALUES (?1, ?2, ?3)",
            params![account.0, name, html],
        )
        .map_err(db_error)?;
        let id = tx.last_insert_rowid();
        tx.commit().map_err(db_error)?;
        Ok(id)
    }

    fn delete_signature_template(&self, account: &AccountId, id: i64) -> Result<()> {
        self.conn()?
            .execute(
                "DELETE FROM signature_templates WHERE account = ?1 AND id = ?2",
                params![account.0, id],
            )
            .map(drop)
            .map_err(db_error)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::{account, store};

    #[test]
    fn signatures_belong_to_an_account_and_one_is_the_default() {
        let s = store();
        let a = account().id;
        let first = s
            .save_signature(&a, None, "Personal", "<b>Ana</b>")
            .unwrap();
        let second = s
            .save_signature(&a, None, "Formal", "<i>Ana G.</i>")
            .unwrap();
        let all = s.signatures(&a).unwrap();
        // The first one made is the default; the next ones are not.
        assert_eq!(
            all.iter().map(|x| (x.id, x.default)).collect::<Vec<_>>(),
            [(first, true), (second, false)]
        );
        s.set_default_signature(&a, Some(second)).unwrap();
        let defaults: Vec<_> = s
            .signatures(&a)
            .unwrap()
            .into_iter()
            .filter(|x| x.default)
            .collect();
        assert_eq!(defaults.len(), 1);
        assert_eq!(defaults[0].id, second);
        // One that does not exist leaves the default where it was.
        assert!(matches!(
            s.set_default_signature(&a, Some(999)),
            Err(Error::NotFound)
        ));
        assert!(s.signature(&a, second).unwrap().unwrap().default);
        s.set_default_signature(&a, None).unwrap();
        assert!(s.signatures(&a).unwrap().iter().all(|x| !x.default));
        s.save_signature(&a, Some(first), "Personal 2", "<u>x</u>")
            .unwrap();
        assert_eq!(s.signature(&a, first).unwrap().unwrap().name, "Personal 2");
        s.delete_signature(&a, first).unwrap();
        assert_eq!(s.signature(&a, first).unwrap(), None);
    }

    #[test]
    fn the_picture_is_kept_apart_and_goes_with_its_signature() {
        let s = store();
        let a = account().id;
        let id = s.save_signature(&a, None, "Mine", "x").unwrap();
        assert!(!s.signature(&a, id).unwrap().unwrap().image);
        assert_eq!(s.signature_image(&a, id).unwrap(), None);
        let image = SignatureImage {
            content_type: "image/png".into(),
            data: vec![1, 2, 3],
        };
        s.set_signature_image(&a, id, Some(&image)).unwrap();
        // Editing the text does not touch it; the list only says that there is one.
        s.save_signature(&a, Some(id), "Mine", "y").unwrap();
        assert!(s.signatures(&a).unwrap()[0].image);
        assert_eq!(s.signature_image(&a, id).unwrap(), Some(image.clone()));
        // It is of its account, and what is too big or empty is refused.
        let other = AccountId("gmail:other@example.com".into());
        assert_eq!(s.signature_image(&other, id).unwrap(), None);
        assert!(matches!(
            s.set_signature_image(&other, id, Some(&image)),
            Err(Error::NotFound)
        ));
        for bad in [vec![], vec![0; MAX_IMAGE + 1]] {
            let bad = SignatureImage {
                content_type: "image/png".into(),
                data: bad,
            };
            assert!(s.set_signature_image(&a, id, Some(&bad)).is_err());
        }
        assert_eq!(s.signature_image(&a, id).unwrap(), Some(image));
        s.set_signature_image(&a, id, None).unwrap();
        assert!(!s.signature(&a, id).unwrap().unwrap().image);
    }

    #[test]
    fn designs_belong_to_an_account_and_go_with_it() {
        let s = store();
        let a = account().id;
        let id = s
            .save_signature_template(&a, "Mine", "<b>{{Name}}</b>")
            .unwrap();
        let other = AccountId("gmail:other@example.com".into());
        assert_eq!(s.signature_templates(&other).unwrap(), []);
        let all = s.signature_templates(&a).unwrap();
        assert_eq!((all[0].id, all[0].html.as_str()), (id, "<b>{{Name}}</b>"));
        // What is refused leaves nothing behind.
        assert!(s.save_signature_template(&a, " ", "x").is_err());
        assert!(
            s.save_signature_template(&a, "n", &"x".repeat(MAX_HTML + 1))
                .is_err()
        );
        for i in 1..MAX_TEMPLATES {
            s.save_signature_template(&a, &format!("t{i}"), "x")
                .unwrap();
        }
        assert!(s.save_signature_template(&a, "one more", "x").is_err());
        // Of another account, it is not deleted; of its own, it is.
        s.delete_signature_template(&other, id).unwrap();
        assert_eq!(
            s.signature_templates(&a).unwrap().len(),
            MAX_TEMPLATES as usize
        );
        s.delete_signature_template(&a, id).unwrap();
        assert_eq!(
            s.signature_templates(&a).unwrap().len(),
            MAX_TEMPLATES as usize - 1
        );
    }

    #[test]
    fn what_is_refused_or_of_another_account_is_not_touched() {
        let s = store();
        let a = account().id;
        let id = s.save_signature(&a, None, "Mine", "x").unwrap();
        let other = AccountId("gmail:other@example.com".into());
        assert!(matches!(
            s.save_signature(&a, Some(id + 1), "n", "x"),
            Err(Error::NotFound)
        ));
        // Another account can neither read nor change it.
        assert_eq!(s.signature(&other, id).unwrap(), None);
        assert!(matches!(
            s.save_signature(&other, Some(id), "n", "x"),
            Err(Error::NotFound)
        ));
        s.delete_signature(&other, id).unwrap();
        assert!(s.signature(&a, id).unwrap().is_some());
        for (name, html) in [
            ("", "x"),
            ("   ", "x"),
            (&"n".repeat(101), "x"),
            ("ok", &"x".repeat(MAX_HTML + 1)),
        ] {
            assert!(s.save_signature(&a, None, name, html).is_err());
        }
        for i in 1..MAX_PER_ACCOUNT {
            s.save_signature(&a, None, &format!("s{i}"), "x").unwrap();
        }
        assert!(s.save_signature(&a, None, "one too many", "x").is_err());
    }

    #[test]
    fn signatures_go_with_their_account() {
        let s = store();
        let a = account().id;
        s.save_signature(&a, None, "Mine", "x").unwrap();
        s.conn()
            .unwrap()
            .execute("DELETE FROM accounts WHERE id = ?1", [&a.0])
            .unwrap();
        assert!(s.signatures(&a).unwrap().is_empty());
    }
}
