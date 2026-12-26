//! A set of UIDs written as ranges (`1:5,7,9:12`), the way IMAP and the sync cursor write it.

use std::collections::BTreeSet;

use serde::{Deserialize, Deserializer, Serialize, Serializer};

/// More than this many UIDs in one set is not a mailbox, it is a damaged cursor.
const MAX_UIDS: u64 = 2_000_000;

#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct Ranges(pub BTreeSet<u32>);

impl Ranges {
    pub fn write(&self) -> String {
        let mut out = String::new();
        let mut iter = self.0.iter().copied().peekable();
        while let Some(start) = iter.next() {
            let mut end = start;
            while iter.peek() == Some(&(end.wrapping_add(1))) && end != u32::MAX {
                end = iter.next().unwrap_or(end);
            }
            if !out.is_empty() {
                out.push(',');
            }
            out.push_str(&if start == end {
                start.to_string()
            } else {
                format!("{start}:{end}")
            });
        }
        out
    }

    pub fn read(text: &str) -> Option<Self> {
        let mut set = BTreeSet::new();
        let mut total = 0u64;
        for part in text.split(',').filter(|p| !p.is_empty()) {
            let (a, b) = match part.split_once(':') {
                Some((a, b)) => (a.parse::<u32>().ok()?, b.parse::<u32>().ok()?),
                None => {
                    let n = part.parse::<u32>().ok()?;
                    (n, n)
                }
            };
            if a == 0 || a > b {
                return None;
            }
            total += u64::from(b - a) + 1;
            if total > MAX_UIDS {
                return None;
            }
            set.extend(a..=b);
        }
        Some(Self(set))
    }
}

impl Serialize for Ranges {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&self.write())
    }
}

impl<'de> Deserialize<'de> for Ranges {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        let text = String::deserialize(d)?;
        Self::read(&text).ok_or_else(|| serde::de::Error::custom("invalid UID set"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_writes_and_reads_compact_ranges() {
        let set = Ranges([1, 2, 3, 5, 7, 8].into());
        assert_eq!(set.write(), "1:3,5,7:8");
        assert_eq!(Ranges::read("1:3,5,7:8"), Some(set));
        assert_eq!(Ranges::read(""), Some(Ranges::default()));
    }

    #[test]
    fn it_refuses_damaged_sets() {
        for bad in ["0", "3:1", "a", "1:", "1:4000000000", "1:2:3"] {
            assert_eq!(Ranges::read(bad), None, "{bad}");
        }
    }
}
