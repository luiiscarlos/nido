//! Which words of a text are misspelled, and the words the person taught nido.

use std::collections::HashSet;

use nido_domain::error::Result;
use nido_domain::ports::{Preferences, SpellChecker};

const OWN_WORDS: &str = "spelling.words";
/// Longest word that is checked or kept, in characters: past it, it is not one.
const MAX_WORD: usize = 50;
/// Longest text that is corrected at once, in bytes.
const MAX_TYPED: usize = 200;
const MAX_SUGGESTIONS: usize = 5;

/// Where each misspelled word starts and ends, in UTF-16 units (how the window counts).
/// Left alone: what is quoted (`>`), links, addresses, file names, anything with digits and
/// whole words in capitals.
pub fn misspelled(
    checker: &impl SpellChecker,
    own: &impl Preferences,
    text: &str,
) -> Result<Vec<(usize, usize)>> {
    let own = own_words(own)?;
    let mut found = vec![];
    let mut at = 0;
    for line in text.split_inclusive('\n') {
        let quoted = line.starts_with('>');
        for token in line.split_inclusive(char::is_whitespace) {
            if !quoted && !is_address(token) {
                for (start, word) in words(token) {
                    if is_checked(word)
                        && !own.contains(&word.to_lowercase())
                        && !checker.knows(word)
                    {
                        let start = at + utf16(&token[..start]);
                        found.push((start, start + utf16(word)));
                    }
                }
            }
            at += utf16(token);
        }
    }
    Ok(found)
}

/// The best first.
pub fn suggestions(checker: &impl SpellChecker, word: &str) -> Vec<String> {
    if !is_checked(word) {
        return vec![];
    }
    let mut found = checker.suggest(word);
    found.truncate(MAX_SUGGESTIONS);
    found
}

/// `typed`, something between two spaces, with its misspelled words fixed. `None`: nothing in it is
/// a safe fix, see [`safe_fix`].
pub fn corrected(
    checker: &impl SpellChecker,
    own: &impl Preferences,
    typed: &str,
) -> Result<Option<String>> {
    // Suggestions are slow: a pasted wall of text would keep the dictionary busy for long.
    if typed.len() > MAX_TYPED {
        return Ok(None);
    }
    let units: Vec<u16> = typed.encode_utf16().collect();
    let mut fixed = String::new();
    let mut at = 0;
    for (start, end) in misspelled(checker, own, typed)? {
        let word = String::from_utf16_lossy(&units[start..end]);
        if let Some(right) = safe_fix(checker, &word) {
            fixed += &String::from_utf16_lossy(&units[at..start]);
            fixed += &right;
            at = end;
        }
    }
    fixed += &String::from_utf16_lossy(&units[at..]);
    Ok((at > 0).then_some(fixed))
}

/// What the person surely meant: the only word that differs just in its accents or, if there is
/// none, the best suggestion when it only has two letters in another order. Nothing that
/// starts with a capital: it may be a name, and «Martin» may be right.
fn safe_fix(checker: &impl SpellChecker, word: &str) -> Option<String> {
    if word.starts_with(char::is_uppercase) {
        return None;
    }
    let found = checker.suggest(word);
    let plain = without_accents(word);
    let mut accents = found.iter().filter(|s| without_accents(s) == plain);
    match (accents.next(), accents.next()) {
        (Some(only), None) => Some(only.clone()),
        (None, _) => found.first().filter(|s| is_swap(word, s)).cloned(),
        _ => None,
    }
}

/// Only the letters of the languages that have a dictionary.
fn without_accents(word: &str) -> String {
    let plain = |c| match c {
        'á' | 'à' | 'â' | 'ä' | 'ã' | 'å' | 'ą' | 'ă' => 'a',
        'é' | 'è' | 'ê' | 'ë' | 'ę' => 'e',
        'í' | 'ì' | 'î' | 'ï' => 'i',
        'ó' | 'ò' | 'ô' | 'ö' | 'õ' => 'o',
        'ú' | 'ù' | 'û' | 'ü' => 'u',
        'ñ' | 'ń' => 'n',
        'ç' | 'ć' => 'c',
        'ł' => 'l',
        'ś' | 'ș' => 's',
        'ț' => 't',
        'ź' | 'ż' => 'z',
        'ά' => 'α',
        'έ' => 'ε',
        'ή' => 'η',
        'ί' | 'ϊ' | 'ΐ' => 'ι',
        'ό' => 'ο',
        'ύ' | 'ϋ' | 'ΰ' => 'υ',
        'ώ' => 'ω',
        'ё' => 'е',
        _ => c,
    };
    word.chars().map(plain).collect()
}

/// Two letters in a row that changed places, and nothing else.
fn is_swap(a: &str, b: &str) -> bool {
    let mut a: Vec<char> = a.chars().collect();
    let b: Vec<char> = b.chars().collect();
    let Some(at) = a.iter().zip(&b).position(|(x, y)| x != y) else {
        return false;
    };
    if at + 1 >= a.len() {
        return false;
    }
    a.swap(at, at + 1);
    a == b
}

/// From now on the word is right, in any language. What is not a word is ignored.
pub fn add_word(own: &impl Preferences, word: &str) -> Result<()> {
    let whole = matches!(words(word).as_slice(), [(0, only)] if *only == word);
    let word = word.to_lowercase();
    let mut all = own_words(own)?;
    if !whole || !is_checked(&word) || !all.insert(word) {
        return Ok(());
    }
    let mut all: Vec<_> = all.into_iter().collect();
    all.sort();
    own.set_preference(OWN_WORDS, &all.join("\n"))
}

fn own_words(own: &impl Preferences) -> Result<HashSet<String>> {
    let saved = own.preference(OWN_WORDS)?.unwrap_or_default();
    Ok(saved.lines().map(str::to_owned).collect())
}

fn utf16(s: &str) -> usize {
    s.encode_utf16().count()
}

/// Links, mail addresses, domains and file names: a dot or an at sign between letters.
fn is_address(token: &str) -> bool {
    let inner = token.trim_matches(|c: char| !c.is_alphanumeric());
    inner.contains("://")
        || inner.contains('@')
        || inner.split('.').collect::<Vec<_>>().windows(2).any(|w| {
            w[0].ends_with(char::is_alphanumeric) && w[1].starts_with(char::is_alphanumeric)
        })
}

/// The words of a token and the byte where each starts. An apostrophe between letters is part of it.
fn words(token: &str) -> Vec<(usize, &str)> {
    let apostrophe = |c| matches!(c, '\'' | '’');
    let mut at = 0;
    let mut found = vec![];
    for piece in token.split_inclusive(|c: char| !is_letter(c) && !apostrophe(c)) {
        let word = piece.trim_matches(|c: char| !is_letter(c));
        if !word.is_empty() {
            let before = piece.len() - piece.trim_start_matches(|c: char| !is_letter(c)).len();
            found.push((at + before, word));
        }
        at += piece.len();
    }
    found
}

fn is_letter(c: char) -> bool {
    c.is_alphanumeric() || is_loose_accent(c)
}

/// Text pasted from a Mac can have its accents apart from the letters. No dictionary has those
/// words: they are left alone, whole.
fn is_loose_accent(c: char) -> bool {
    matches!(c, '\u{300}'..='\u{36f}')
}

fn is_checked(word: &str) -> bool {
    (2..=MAX_WORD).contains(&word.chars().count())
        && !word.contains(char::is_numeric)
        && !word.contains(is_loose_accent)
        && word.contains(char::is_lowercase)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    /// Only knows these words.
    struct Known(&'static [&'static str]);
    impl SpellChecker for Known {
        fn knows(&self, word: &str) -> bool {
            self.0.contains(&word)
        }
        fn suggest(&self, _: &str) -> Vec<String> {
            (0..9).map(|n| n.to_string()).collect()
        }
    }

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

    fn marked(text: &str, own: &Kept) -> Vec<String> {
        let units: Vec<u16> = text.encode_utf16().collect();
        misspelled(&Known(&["hola", "don't"]), own, text)
            .unwrap()
            .into_iter()
            .map(|(from, to)| String::from_utf16(&units[from..to]).unwrap())
            .collect()
    }

    #[test]
    fn marks_the_words_where_the_window_counts_them() {
        let own = Kept::default();
        assert_eq!(
            marked("hola 👋🏽 ¿qeu? «tal»\r\nhola-mal 'fin'", &own),
            ["qeu", "tal", "mal", "fin"]
        );
        assert_eq!(marked("don't", &own), [""; 0]);
    }

    #[test]
    fn leaves_alone_what_is_not_prose() {
        let text = "> citaa\nhttps://ejemplo.com/mal www.mal.com a@mal.com (informee.pdf) v2mal IVA x reunio\u{301}n";
        assert_eq!(marked(text, &Kept::default()), [""; 0]);
        // The end of a sentence is not a domain.
        assert_eq!(
            marked("hola mal. hola mal...", &Kept::default()),
            ["mal", "mal"]
        );
    }

    #[test]
    fn a_word_added_is_right_from_then_on_in_any_case() {
        let own = Kept::default();
        add_word(&own, "Nido").unwrap();
        add_word(&own, "zeta").unwrap();
        for bad in ["dos palabras", "a\nb", "", "\n"] {
            add_word(&own, bad).unwrap();
        }
        assert_eq!(own.0.borrow().as_deref(), Some("nido\nzeta"));
        assert_eq!(marked("nido Nido zeta mal", &own), ["mal"]);
    }

    #[test]
    fn only_what_is_surely_meant_is_corrected() {
        /// Offers these for any word, and knows only them.
        struct Offers(&'static [&'static str]);
        impl SpellChecker for Offers {
            fn knows(&self, word: &str) -> bool {
                self.0.contains(&word)
            }
            fn suggest(&self, _: &str) -> Vec<String> {
                self.0.iter().map(|s| s.to_string()).collect()
            }
        }
        let fix =
            |typed: &str, offers| corrected(&Offers(offers), &Kept::default(), typed).unwrap();
        for (typed, offers, right) in [
            ("reunion", &["reunión"][..], "reunión"),
            ("«tambien»,", &["cambien", "también"], "«también»,"),
            ("qeu", &["que", "qu"], "que"),
            ("👋qeu-qeu", &["que"], "👋que-que"),
        ] {
            assert_eq!(fix(typed, offers).as_deref(), Some(right), "{typed}");
        }
        for (typed, offers) in [
            ("envio", &["envío", "envió"][..]),
            ("tenmos", &["tenemos"]),
            ("thier", &["tier", "their"]),
            ("Martin", &["Martín", "martín"]),
            ("reunion.com", &["reunión"]),
            ("email", &[]),
            ("reunión", &["reunión"]),
        ] {
            assert_eq!(fix(typed, offers), None, "{typed}");
        }
        assert_eq!(fix(&"qeu-".repeat(MAX_TYPED), &["que"]), None);
        let own = Kept::default();
        add_word(&own, "reunion").unwrap();
        assert_eq!(
            corrected(&Offers(&["reunión"]), &own, "reunion").unwrap(),
            None
        );
    }

    #[test]
    fn a_few_suggestions_and_none_for_what_is_not_checked() {
        assert_eq!(suggestions(&Known(&[]), "qeu").len(), MAX_SUGGESTIONS);
        assert!(suggestions(&Known(&[]), &"a".repeat(MAX_WORD + 1)).is_empty());
    }
}
