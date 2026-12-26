//! What a search asks for, read from what the person typed: words and conditions such as
//! `from: ana` or `before:2026-03`, joined with `AND` (or nothing) and `OR`.

use crate::model::MailboxRole;

/// A calendar day, in the person's time zone.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Day {
    pub year: u16,
    pub month: u8,
    pub day: u8,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Place {
    Role(MailboxRole),
    /// A label or folder, as typed.
    Named(String),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum State {
    Read,
    Unread,
    Starred,
    /// Nido's own flag, which no server knows.
    Flagged,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Term {
    /// Anywhere in the message.
    Text(String),
    From(String),
    /// Also in copy.
    To(String),
    Subject(String),
    In(Place),
    /// The day itself is out.
    Before(Day),
    /// The day itself is in.
    Since(Day),
    Is(State),
    HasAttachment,
}

/// A message matches if it meets every term of any of the groups. No group is empty.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Query {
    pub any: Vec<Vec<Term>>,
}

struct Token {
    text: String,
    /// Starts with a quote: it is never a reserved word.
    quoted: bool,
}

impl Query {
    pub fn parse(text: &str) -> Self {
        let mut any = vec![vec![]];
        let mut tokens = tokens(text).into_iter().peekable();
        while let Some(token) = tokens.next() {
            if !token.quoted && token.text == "OR" {
                any.push(vec![]);
                continue;
            }
            if !token.quoted && token.text == "AND" {
                continue;
            }
            let term = match reserved(&token) {
                None => Some(Term::Text(token.text)),
                Some((_, "")) => {
                    let value =
                        tokens.next_if(|t| t.quoted || (reserved(t).is_none() && !is_joiner(t)));
                    // Without a value it is still being typed.
                    value.map(|v| {
                        term(&token.text, &v.text)
                            .unwrap_or_else(|| Term::Text(format!("{}{}", token.text, v.text)))
                    })
                }
                Some((key, value)) => {
                    Some(term(key, value).unwrap_or_else(|| Term::Text(token.text.clone())))
                }
            };
            if let (Some(term), Some(group)) = (term, any.last_mut()) {
                group.push(term);
            }
        }
        any.retain(|group| !group.is_empty());
        Self { any }
    }
}

fn is_joiner(token: &Token) -> bool {
    matches!(token.text.as_str(), "AND" | "OR")
}

/// Words split by spaces, except inside quotes, which are dropped. One that is never closed
/// reaches the end.
fn tokens(text: &str) -> Vec<Token> {
    let mut out = vec![];
    let mut inside = false;
    let mut now: Option<Token> = None;
    for c in text.chars() {
        if c.is_whitespace() && !inside {
            out.extend(now.take());
            continue;
        }
        let token = now.get_or_insert_with(|| Token {
            text: String::new(),
            quoted: c == '"',
        });
        if c == '"' {
            inside = !inside;
        } else {
            token.text.push(c);
        }
    }
    out.extend(now);
    out.retain(|t| !t.text.trim().is_empty());
    out
}

/// The reserved word a token starts with, its colon included, and what follows it.
fn reserved(token: &Token) -> Option<(&str, &str)> {
    const KEYS: [&str; 8] = [
        "from:", "to:", "subject:", "in:", "before:", "since:", "is:", "has:",
    ];
    if token.quoted {
        return None;
    }
    let (key, value) = token.text.split_at(token.text.find(':')? + 1);
    KEYS.iter()
        .any(|k| k.eq_ignore_ascii_case(key))
        .then_some((key, value))
}

/// `None` if the value means nothing for that word.
fn term(key: &str, value: &str) -> Option<Term> {
    let known = value.to_lowercase();
    Some(match key.to_ascii_lowercase().as_str() {
        "from:" => Term::From(value.into()),
        "to:" => Term::To(value.into()),
        "subject:" => Term::Subject(value.into()),
        "in:" => Term::In(match known.as_str() {
            "inbox" => Place::Role(MailboxRole::Inbox),
            "sent" => Place::Role(MailboxRole::Sent),
            "drafts" | "draft" => Place::Role(MailboxRole::Drafts),
            "trash" => Place::Role(MailboxRole::Trash),
            "spam" | "junk" => Place::Role(MailboxRole::Junk),
            "archive" => Place::Role(MailboxRole::Archive),
            _ => Place::Named(value.into()),
        }),
        "before:" => Term::Before(day(value)?),
        "since:" => Term::Since(day(value)?),
        "is:" => Term::Is(match known.as_str() {
            "read" => State::Read,
            "unread" => State::Unread,
            "starred" => State::Starred,
            "flagged" => State::Flagged,
            _ => return None,
        }),
        "has:" if matches!(known.as_str(), "attachment" | "attachments") => Term::HasAttachment,
        _ => return None,
    })
}

/// `2026`, `2026-03` or `2026-03-15`, also with `/`: the first day of what is left out.
fn day(text: &str) -> Option<Day> {
    let mut parts = text.split(['-', '/']);
    let mut next = |digits: std::ops::RangeInclusive<usize>| match parts.next() {
        None => Some(None),
        Some(p) if digits.contains(&p.len()) && p.bytes().all(|b| b.is_ascii_digit()) => {
            p.parse::<u16>().ok().map(Some)
        }
        Some(_) => None,
    };
    let year = next(4..=4)??;
    let month = next(1..=2)?.unwrap_or(1);
    let day = next(1..=2)?.unwrap_or(1);
    let leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
    let last = match month {
        2 if leap => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        1..=12 => 31,
        _ => return None,
    };
    // 1970: before that, the instants are negative.
    (year >= 1970 && (1..=last).contains(&day) && parts.next().is_none()).then_some(Day {
        year,
        month: month as u8,
        day: day as u8,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn text(s: &str) -> Term {
        Term::Text(s.into())
    }

    fn date(year: u16, month: u8, day: u8) -> Day {
        Day { year, month, day }
    }

    #[test]
    fn conditions_are_read_with_or_without_a_space() {
        let expected = vec![vec![
            Term::From("no-reply@example.com".into()),
            Term::Subject("dos palabras".into()),
            Term::Is(State::Unread),
            text("hola"),
        ]];
        for q in [
            r#"from:no-reply@example.com subject:"dos palabras" is:unread hola"#,
            r#"FROM: no-reply@example.com AND subject: "dos palabras" Is: UNREAD hola"#,
        ] {
            assert_eq!(Query::parse(q).any, expected, "{q}");
        }
    }

    #[test]
    fn or_joins_less_than_and() {
        assert_eq!(
            Query::parse("a b OR in:spam AND has:attachment").any,
            [
                vec![text("a"), text("b")],
                vec![
                    Term::In(Place::Role(MailboxRole::Junk)),
                    Term::HasAttachment
                ],
            ]
        );
        // Only in capitals, and never inside quotes.
        assert_eq!(
            Query::parse(r#"a or "OR""#).any,
            [vec![text("a"), text("or"), text("OR")]]
        );
    }

    #[test]
    fn what_is_half_typed_is_left_out() {
        for q in ["", "  ", "from:", "from: OR", "OR AND", "\"\"", "from: to:"] {
            assert!(Query::parse(q).any.is_empty(), "{q:?}");
        }
        assert_eq!(
            Query::parse("from: is:read").any,
            [vec![Term::Is(State::Read)]]
        );
    }

    #[test]
    fn what_means_nothing_is_text() {
        for q in [
            "is:raro",
            "has:drive",
            "before:ayer",
            "label:x",
            "https://x.com",
            "since:2026-02-30",
            "since:2026-13",
            "since:26-1-1",
            "since:2026-1-1-1",
            "since:2026-",
            "since:0001",
        ] {
            assert_eq!(Query::parse(q).any, [vec![text(q)]], "{q}");
        }
        assert_eq!(Query::parse(r#""from:ana""#).any, [vec![text("from:ana")]]);
        assert_eq!(Query::parse("is: raro").any, [vec![text("is:raro")]]);
    }

    #[test]
    fn a_date_can_leave_out_the_day_and_the_month() {
        assert_eq!(
            Query::parse("since:2024/2/29 before:2026-03 before:2026").any,
            [vec![
                Term::Since(date(2024, 2, 29)),
                Term::Before(date(2026, 3, 1)),
                Term::Before(date(2026, 1, 1)),
            ]]
        );
    }
}
