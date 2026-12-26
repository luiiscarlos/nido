//! A search, in the syntax of Gmail.

use jiff::civil::date;
use jiff::tz::TimeZone;
use nido_domain::model::MailboxRole;
use nido_domain::query::{Day, Place, Query, State, Term};

const BRACKETS: [char; 4] = ['(', ')', '{', '}'];

/// `None` if there is nothing in it that Gmail can look for.
pub(crate) fn to_gmail(text: &str) -> Option<String> {
    let query = Query::parse(text);
    // Groups between brackets are the syntax of Gmail itself: they go as they are, unless there is
    // something in the query that Gmail would not understand.
    let ours = |t: &Term| matches!(t, Term::Since(_) | Term::Is(State::Flagged));
    if !query.any.is_empty() && text.contains(BRACKETS) && !query.any.iter().flatten().any(ours) {
        return Some(text.trim().into());
    }
    let mut groups: Vec<String> = query
        .any
        .iter()
        .filter_map(|terms| Some(terms.iter().map(one).collect::<Option<Vec<_>>>()?.join(" ")))
        .collect();
    match groups.len() {
        0 | 1 => groups.pop(),
        _ => Some(format!("({})", groups.join(") OR ("))),
    }
}

/// `None` for what only nido knows.
fn one(term: &Term) -> Option<String> {
    Some(match term {
        Term::Text(t) => value(t),
        Term::From(t) => format!("from:{}", value(t)),
        Term::To(t) => format!("{{to:{0} cc:{0}}}", value(t)),
        Term::Subject(t) => format!("subject:{}", value(t)),
        Term::In(Place::Role(role)) => match role {
            MailboxRole::Inbox => "in:inbox",
            MailboxRole::Sent => "in:sent",
            MailboxRole::Drafts => "in:drafts",
            MailboxRole::Trash => "in:trash",
            MailboxRole::Junk => "in:spam",
            MailboxRole::Archive => "in:archive",
            MailboxRole::All => return None,
        }
        .into(),
        // Gmail writes the spaces and the levels of a label as hyphens.
        Term::In(Place::Named(name)) => format!("in:{}", value(&name.replace([' ', '/'], "-"))),
        Term::Before(day) => format!("before:{}", start(*day)?),
        Term::Since(day) => format!("after:{}", start(*day)?),
        Term::Is(State::Read) => "is:read".into(),
        Term::Is(State::Unread) => "is:unread".into(),
        Term::Is(State::Starred) => "is:starred".into(),
        Term::Is(State::Flagged) => return None,
        Term::HasAttachment => "has:attachment".into(),
    })
}

fn value(text: &str) -> String {
    if text.contains(char::is_whitespace) || text.contains(BRACKETS) {
        format!("\"{text}\"")
    } else {
        text.into()
    }
}

/// When a day starts here. Gmail takes a date as one of the Pacific time zone.
fn start(day: Day) -> Option<i64> {
    let year = day.year.try_into().ok()?;
    let day = date(year, day.month.try_into().ok()?, day.day.try_into().ok()?);
    // Where the clock changes at midnight, the first hour that there is.
    let at = TimeZone::system()
        .to_ambiguous_zoned_datetime(day.at(0, 0, 0, 0))
        .compatible()
        .ok()?;
    Some(at.timestamp().as_second())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn conditions_become_the_ones_of_gmail() {
        for (typed, sent) in [
            ("hola label:x -no", "hola label:x -no"),
            (
                "from: \"Ana Ruiz\" to:b@x.com",
                "from:\"Ana Ruiz\" {to:b@x.com cc:b@x.com}",
            ),
            (
                "a b OR in: \"Mis viajes/2026\" is:unread",
                "(a b) OR (in:Mis-viajes-2026 is:unread)",
            ),
            ("in:junk has:attachment", "in:spam has:attachment"),
            // Nido's flag is not sent.
            ("is:flagged OR is:starred", "is:starred"),
            ("(a OR b) c", "(a OR b) c"),
            ("(a) is:flagged OR (b) is:read", "\"(b)\" is:read"),
        ] {
            assert_eq!(to_gmail(typed).as_deref(), Some(sent), "{typed}");
        }
        for nothing in ["", "from:", "is:flagged ana"] {
            assert_eq!(to_gmail(nothing), None, "{nothing}");
        }
    }

    #[test]
    fn days_go_as_instants_of_this_time_zone() {
        let at = TimeZone::system()
            .to_ambiguous_zoned_datetime(date(2026, 3, 1).at(0, 0, 0, 0))
            .compatible()
            .unwrap();
        assert_eq!(
            to_gmail("since:2026-03 before:2026-03-01").unwrap(),
            format!("after:{0} before:{0}", at.timestamp().as_second())
        );
    }
}
