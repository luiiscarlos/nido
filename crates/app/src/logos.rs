//! The logos of well-known brands, inside nido (`ui/src/logos`), so that showing one asks nobody.
//!
//! Each comes from the certificate with which the brand gives it to mail programs. Its terms: only
//! next to the mail of the domains of the certificate, and asking at least every 7 days whether it
//! has been revoked (`crates/app/logos.py`).

mod brands;

use nido_domain::error::Result;
use nido_domain::model::{MessageHeader, Timestamp};
use nido_domain::ports::{Preferences, Revocations};

use crate::senders::confirmed_from;
use brands::BRANDS;

pub struct Brand {
    /// Of its file.
    name: &'static str,
    /// Of its certificate, in hexadecimal.
    serial: &'static str,
    /// The end of its certificate.
    until: Timestamp,
    domains: &'static [&'static str],
}

const PREFERENCE: &str = "logos.checked";
const DAY: Timestamp = 24 * 60 * 60;

/// When the certificates were last checked, and the ones that were revoked.
#[derive(Default)]
pub struct Checked {
    at: Timestamp,
    revoked: Vec<String>,
}

impl Checked {
    pub fn load(store: &impl Preferences) -> Result<Self> {
        let kept = store.preference(PREFERENCE)?.unwrap_or_default();
        let mut words = kept.split_whitespace();
        Ok(Self {
            at: words.next().and_then(|at| at.parse().ok()).unwrap_or(0),
            revoked: words.map(str::to_owned).collect(),
        })
    }

    /// The name of the logo of who sent a message, if the mail server confirmed the sender.
    pub fn logo(&self, h: &MessageHeader, now: Timestamp) -> Option<&'static str> {
        if !(0..7 * DAY).contains(&(now - self.at)) {
            return None;
        }
        BRANDS
            .iter()
            .find(|b| confirmed_from(h, b.domains))
            .filter(|b| now < b.until && !self.revoked.iter().any(|r| r == b.serial))
            .map(|b| b.name)
    }
}

/// Checks the certificates again, once a day at most.
pub async fn refresh(
    source: &impl Revocations,
    store: &impl Preferences,
    now: Timestamp,
) -> Result<()> {
    if (0..DAY).contains(&(now - Checked::load(store)?.at)) {
        return Ok(());
    }
    let serials: Vec<_> = BRANDS.iter().map(|b| b.serial).collect();
    let revoked = source.revoked(&serials).await?;
    store.set_preference(PREFERENCE, &format!("{now} {}", revoked.join(" ")))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::header;
    use nido_domain::error::Error;
    use nido_domain::model::Address;
    use std::cell::RefCell;
    use std::collections::HashSet;

    const NOW: Timestamp = 1_798_300_000;

    #[derive(Default)]
    struct Kept(RefCell<Option<String>>);
    impl Preferences for Kept {
        fn preference(&self, _: &str) -> Result<Option<String>> {
            Ok(self.0.borrow().clone())
        }
        fn set_preference(&self, _: &str, value: &str) -> Result<()> {
            *self.0.borrow_mut() = Some(value.into());
            Ok(())
        }
    }

    struct Authority(Option<Vec<String>>);
    impl Revocations for Authority {
        async fn revoked(&self, _: &[&str]) -> Result<Vec<String>> {
            self.0.clone().ok_or(Error::Network("down".into()))
        }
    }

    fn from(email: &str, verified: bool) -> MessageHeader {
        let mut h = header("m1");
        h.from = Some(Address {
            name: None,
            email: email.into(),
        });
        h.verified = verified;
        h
    }

    #[tokio::test]
    async fn a_logo_needs_a_confirmed_sender_and_a_certificate_checked_this_week() {
        let kept = Kept::default();
        let ikea = from("a@news.ikea.es", true);
        let logo = |h: &_, now| Checked::load(&kept).unwrap().logo(h, now);
        assert_eq!(logo(&ikea, NOW), None, "never checked");
        refresh(&Authority(Some(vec![])), &kept, NOW).await.unwrap();
        assert_eq!(logo(&ikea, NOW + 6 * DAY), Some("ikea"));
        assert_eq!(logo(&ikea, NOW + 7 * DAY), None, "too long ago");
        assert_eq!(logo(&ikea, NOW - 1), None, "the clock went back");
        assert_eq!(logo(&from("a@ikea.es", false), NOW), None);
        assert_eq!(logo(&from("a@notikea.es", true), NOW), None);

        // Without a connection, what was known goes on being so.
        let down = refresh(&Authority(None), &kept, NOW + 2 * DAY).await;
        assert!(down.is_err() && logo(&ikea, NOW + 2 * DAY).is_some());
        // Not even asked for on the same day.
        assert!(refresh(&Authority(None), &kept, NOW + 9).await.is_ok());
    }

    #[tokio::test]
    async fn a_revoked_or_expired_certificate_has_no_logo() {
        let kept = Kept::default();
        let ikea = BRANDS.iter().find(|b| b.name == "ikea").unwrap();
        let revoked = Authority(Some(vec![ikea.serial.into()]));
        refresh(&revoked, &kept, NOW).await.unwrap();
        let checked = Checked::load(&kept).unwrap();
        assert_eq!(checked.logo(&from("a@ikea.es", true), NOW), None);
        assert_eq!(checked.logo(&from("a@zara.com", true), NOW), Some("zara"));
        let checked = Checked {
            at: ikea.until,
            revoked: vec![],
        };
        assert_eq!(checked.logo(&from("a@ikea.es", true), ikea.until), None);
    }

    #[test]
    fn no_domain_is_of_two_brands_and_every_logo_is_there() {
        let mut seen = HashSet::new();
        for b in &BRANDS {
            assert!(b.domains.iter().all(|d| seen.insert(d)), "{}", b.name);
            let file = format!(
                "{}/../../ui/src/logos/{}.svg",
                env!("CARGO_MANIFEST_DIR"),
                b.name
            );
            assert!(std::path::Path::new(&file).exists(), "{file}");
        }
    }
}
