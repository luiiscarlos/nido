//! New mail: what a sync has brought that is worth a notice, and what the notice says.

use std::collections::HashSet;

use nido_domain::error::Result;
use nido_domain::model::{
    Account, AccountId, Address, Language, MailboxRole, MessageHeader, Timestamp,
};
use nido_domain::ports::{MessageStore, Mutes};

use crate::text::printable;

/// Older mail is not news: it comes from a long time without opening nido.
const RECENT: Timestamp = 24 * 60 * 60;
/// Most messages counted for one notice.
const MAX: usize = 50;
/// Longest text taken from a message, in characters.
const MAX_TEXT: usize = 120;

/// What an account has before a sync.
pub struct Known {
    ids: HashSet<String>,
    /// Date of the newest message of the inbox. A download cut short goes on with older ones.
    newest: Timestamp,
}

/// `None` if nothing was downloaded yet: the first download is not new mail.
pub fn known<S: MessageStore>(store: &S, account: &AccountId) -> Result<Option<Known>> {
    if store.cursor(account)?.is_none() {
        return Ok(None);
    }
    let newest = match inbox(store, account)? {
        Some(inbox) => store.headers(account, &inbox, 1, 0)?,
        None => vec![],
    };
    Ok(Some(Known {
        ids: store.message_ids(account)?.into_iter().collect(),
        newest: newest.first().and_then(|h| h.date).unwrap_or(0),
    }))
}

fn inbox<S: MessageStore>(store: &S, account: &AccountId) -> Result<Option<String>> {
    let boxes = store.mailboxes(account)?.into_iter();
    Ok(boxes
        .filter(|m| m.role == Some(MailboxRole::Inbox))
        .map(|m| m.id)
        .next())
}

/// What is in the inbox since `known`, unread and from someone else, newest first. Without the
/// muted conversations.
pub fn arrivals<S: MessageStore + Mutes>(
    store: &S,
    account: &Account,
    known: &Known,
    now: Timestamp,
) -> Result<Vec<MessageHeader>> {
    let Some(inbox) = inbox(store, &account.id)? else {
        return Ok(vec![]);
    };
    // A message dated in the future does not silence the next ones.
    let since = known.newest.min(now).max(now - RECENT);
    let mut new = store.headers(&account.id, &inbox, MAX, 0)?;
    new.retain(|h| {
        let thread = h.thread_id.as_ref().unwrap_or(&h.key.id);
        !known.ids.contains(&h.key.id)
            && is_news(h, &account.email, since)
            && !store.is_muted(&account.id, thread).unwrap_or(false)
    });
    Ok(new)
}

fn is_news(h: &MessageHeader, own: &str, since: Timestamp) -> bool {
    let mine = |a: &Address| a.email.eq_ignore_ascii_case(own);
    !h.flags.seen
        && !h.flags.draft
        && h.date.is_some_and(|d| d >= since)
        && !h.from.as_ref().is_some_and(mine)
}

/// Title and text of the notice; `None` if there is nothing new. Without `details` it says nothing
/// about who writes or what.
pub fn notice(
    new: &[MessageHeader],
    details: bool,
    language: Language,
) -> Option<(String, String)> {
    let short = |text: &str| {
        printable(text)
            .trim()
            .chars()
            .take(MAX_TEXT)
            .collect::<String>()
    };
    let sender = |h: &MessageHeader| {
        let from = h.from.as_ref();
        let name = from.and_then(|a| a.name.as_deref()).map(short);
        name.filter(|n| !n.is_empty())
            .unwrap_or_else(|| from.map(|a| short(&a.email)).unwrap_or_default())
    };
    let title = match (new.len(), language) {
        (0, _) => return None,
        (1, _) if details => sender(&new[0]),
        (1, Language::Spanish) => "Correo nuevo".into(),
        (1, Language::English) => "New message".into(),
        (n, Language::Spanish) => format!("{n} correos nuevos"),
        (n, Language::English) => format!("{n} new messages"),
    };
    let text = match new {
        _ if !details => String::new(),
        [one] => short(one.subject.as_deref().unwrap_or("")),
        many => {
            let mut names: Vec<String> = vec![];
            for name in many.iter().map(sender) {
                if !names.contains(&name) {
                    names.push(name);
                }
            }
            short(&names.join(", "))
        }
    };
    Some((title, text))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::header;

    fn from(id: &str, name: Option<&str>, subject: &str) -> MessageHeader {
        MessageHeader {
            verified: false,
            from: Some(Address {
                name: name.map(Into::into),
                email: format!("{id}@example.com"),
            }),
            subject: Some(subject.into()),
            ..header(id)
        }
    }

    #[test]
    fn a_notice_says_who_writes_only_with_details() {
        let one = [from("ana", Some("Ana\u{202e}\n"), "Plan\u{202e}")];
        let many = [
            from("ana", Some("Ana"), "a"),
            from("eva", None, "b"),
            from("ana", Some("Ana"), "c"),
        ];
        let says = |new: &[_], details, language| notice(new, details, language).unwrap();
        let pair = |a: &str, b: &str| (a.to_owned(), b.to_owned());
        assert_eq!(notice(&[], true, Language::Spanish), None);
        assert_eq!(says(&one, true, Language::Spanish), pair("Ana", "Plan"));
        assert_eq!(
            says(&one, false, Language::Spanish),
            pair("Correo nuevo", "")
        );
        assert_eq!(
            says(&many, true, Language::Spanish),
            pair("3 correos nuevos", "Ana, eva@example.com")
        );
        assert_eq!(
            says(&many, false, Language::English),
            pair("3 new messages", "")
        );
        let long = [from("ana", None, &"ñ".repeat(5000))];
        assert_eq!(
            says(&long, true, Language::English).1.chars().count(),
            MAX_TEXT
        );
    }

    #[test]
    fn only_recent_unread_mail_from_someone_else_is_news() {
        let since = 1_000_000;
        let with = |change: &dyn Fn(&mut MessageHeader)| {
            let mut h = from("ana", None, "x");
            h.date = Some(since);
            change(&mut h);
            is_news(&h, "me@example.com", since)
        };
        assert!(with(&|_| {}));
        assert!(!with(&|h| h.flags.seen = true));
        assert!(!with(&|h| h.flags.draft = true));
        assert!(!with(&|h| h.date = Some(since - 1)));
        assert!(!with(&|h| h.date = None));
        assert!(!with(
            &|h| h.from.as_mut().unwrap().email = "Me@example.com".into()
        ));
    }
}
