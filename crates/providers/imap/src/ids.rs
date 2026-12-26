//! What identifies a message and a folder. The window sends these back, so each one is checked
//! before it goes into a command.

use nido_domain::error::{Error, Result};

/// A folder name is what the server gave: no controls (a CR or LF would end the command), no
/// NUL, and not longer than the protocol is ever asked to carry.
pub fn valid_folder(name: &str) -> bool {
    (1..=255).contains(&name.len()) && !name.chars().any(char::is_control)
}

/// `validity:uid:folder`. The folder goes last because it may hold a `:`.
pub fn message_id(folder: &str, validity: u32, uid: u32) -> String {
    format!("{validity}:{uid}:{folder}")
}

pub struct Id<'a> {
    pub validity: u32,
    pub uid: u32,
    pub folder: &'a str,
}

pub fn parse_id(id: &str) -> Result<Id<'_>> {
    let mut parts = id.splitn(3, ':');
    let (validity, uid, folder) = (parts.next(), parts.next(), parts.next());
    match (
        validity.and_then(|v| v.parse().ok()),
        uid.and_then(|u| u.parse::<u32>().ok()).filter(|&u| u > 0),
        folder.filter(|f| valid_folder(f)),
    ) {
        (Some(validity), Some(uid), Some(folder)) => Ok(Id {
            validity,
            uid,
            folder,
        }),
        _ => Err(Error::NotFound),
    }
}

/// A conversation id from the oldest message the headers name. The same thread gets the same id
/// in every folder, so a reply in Sent joins its conversation. The hash only has to be stable:
/// FNV-1a, which does not change between versions of Rust.
pub fn thread_of(
    references: &[String],
    in_reply_to: Option<&str>,
    own: Option<&str>,
) -> Option<String> {
    let root = references
        .first()
        .map(String::as_str)
        .or(in_reply_to)
        .or(own)?;
    let mut hash = 0xcbf2_9ce4_8422_2325u64;
    for byte in root.trim().to_ascii_lowercase().bytes() {
        hash = (hash ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3);
    }
    Some(format!("{hash:016x}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_id_goes_round_with_a_colon_in_the_folder() {
        let id = message_id("INBOX.a:b", 7, 42);
        let parsed = parse_id(&id).unwrap();
        assert_eq!(
            (parsed.validity, parsed.uid, parsed.folder),
            (7, 42, "INBOX.a:b")
        );
    }

    #[test]
    fn bad_ids_are_not_found() {
        for bad in ["", "1:2", "x:2:INBOX", "1:0:INBOX", "1:2:", "1:2:IN\r\nBOX"] {
            assert!(parse_id(bad).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn a_thread_is_named_by_its_oldest_message() {
        let refs = vec!["<a@x>".to_string(), "<b@x>".to_string()];
        let one = thread_of(&refs, Some("<b@x>"), Some("<c@x>"));
        let two = thread_of(&[], None, Some("<A@x>"));
        let same = thread_of(&[], Some("<a@x>"), Some("<z@x>"));
        assert_eq!(one, two);
        assert_eq!(two, same);
        assert_eq!(thread_of(&[], None, None), None);
    }
}
