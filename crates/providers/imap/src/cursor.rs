//! Where the sync of an account has got to, which the core keeps and gives back as it is.
//!
//! IMAP numbers the messages of each folder (UIDs) and renumbers them all if the folder is
//! recreated (UIDVALIDITY). To tell what is new, gone or changed since the last time, the cursor
//! remembers which UIDs each folder had and which of them were unread and starred.

use std::collections::BTreeMap;

use nido_domain::error::{Error, Result};
use nido_domain::model::SyncCursor;
use serde::{Deserialize, Serialize};

use crate::ranges::Ranges;

/// A cursor bigger than this is not ours.
const MAX_CURSOR: usize = 16 * 1024 * 1024;

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
pub struct Folder {
    pub validity: u32,
    /// The UIDs the core already has.
    pub all: Ranges,
    pub unseen: Ranges,
    pub flagged: Ranges,
    /// The folder is first downloaded from its newest UID down: everything from here down is
    /// still to come. 0 when there is nothing left.
    pub pending: u32,
}

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
pub struct Cursor {
    pub version: u8,
    /// The folders still to look at in this round, in order.
    pub queue: Vec<String>,
    pub folders: BTreeMap<String, Folder>,
}

impl Cursor {
    pub fn new() -> Self {
        Self {
            version: 1,
            ..Self::default()
        }
    }

    pub fn parse(cursor: &SyncCursor) -> Result<Self> {
        // A cursor that cannot be read is no use: starting again is the way out, not failing for ever.
        let damaged = || Error::CursorExpired;
        if cursor.0.len() > MAX_CURSOR {
            return Err(damaged());
        }
        let parsed: Self = serde_json::from_str(&cursor.0).map_err(|_| damaged())?;
        // Another version's cursor cannot be read: start again.
        if parsed.version != 1 {
            return Err(Error::CursorExpired);
        }
        Ok(parsed)
    }

    pub fn write(&self) -> Result<SyncCursor> {
        serde_json::to_string(self)
            .map(SyncCursor)
            .map_err(|_| Error::Protocol("unwritable IMAP sync cursor".into()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_cursor_goes_round() {
        let mut cursor = Cursor::new();
        cursor.queue.push("INBOX".into());
        cursor.folders.insert(
            "INBOX".into(),
            Folder {
                validity: 9,
                all: Ranges([1, 2, 3, 9].into()),
                unseen: Ranges([9].into()),
                flagged: Ranges::default(),
                pending: 0,
            },
        );
        let back = Cursor::parse(&cursor.write().unwrap()).unwrap();
        assert_eq!(back.queue, ["INBOX"]);
        assert_eq!(back.folders["INBOX"].all.write(), "1:3,9");
        assert_eq!(back.folders["INBOX"].unseen.write(), "9");
    }

    #[test]
    fn a_damaged_or_foreign_cursor_is_refused() {
        assert!(matches!(
            Cursor::parse(&SyncCursor("{".into())),
            Err(Error::CursorExpired)
        ));
        let other = SyncCursor(r#"{"version":2,"queue":[],"folders":{}}"#.into());
        assert!(matches!(Cursor::parse(&other), Err(Error::CursorExpired)));
        let bad = SyncCursor(
            r#"{"version":1,"queue":[],"folders":{"A":{"validity":1,"all":"x","unseen":"","flagged":"","pending":0}}}"#.into(),
        );
        assert!(Cursor::parse(&bad).is_err());
    }
}
