//! Spell checking adapter. Implements `SpellChecker` with Hunspell dictionaries that travel inside
//! nido: nothing is asked to the system and no text leaves the computer.

use nido_domain::error::{Error, Result};
use nido_domain::model::Language;
use nido_domain::ports::SpellChecker;

/// A dictionary in memory, a few megabytes: whoever uses it keeps only the one in use.
pub struct Dictionary(spellbook::Dictionary);

impl Dictionary {
    pub fn load(language: Language) -> Result<Self> {
        let (rules, words) = match language {
            Language::Spanish => (
                include_str!("../dictionaries/es.aff"),
                include_str!("../dictionaries/es.dic"),
            ),
            Language::English => (
                include_str!("../dictionaries/en.aff"),
                include_str!("../dictionaries/en.dic"),
            ),
        };
        spellbook::Dictionary::new(rules, words)
            .map(Self)
            .map_err(|_| Error::Storage("unreadable dictionary".into()))
    }
}

impl SpellChecker for Dictionary {
    fn knows(&self, word: &str) -> bool {
        self.0.check(word)
    }

    fn suggest(&self, word: &str) -> Vec<String> {
        let mut found = vec![];
        self.0.suggest(word, &mut found);
        found
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_language_knows_its_words_and_suggests_the_right_one_first() {
        let spanish = Dictionary::load(Language::Spanish).unwrap();
        for good in ["mañana", "Mañana", "reunión", "podríais", "Madrid"] {
            assert!(spanish.knows(good), "{good}");
        }
        for (bad, right) in [("tenmos", "tenemos"), ("reunion", "reunión")] {
            assert!(!spanish.knows(bad), "{bad}");
            assert_eq!(spanish.suggest(bad)[0], right);
        }

        let english = Dictionary::load(Language::English).unwrap();
        assert!(english.knows("don't") && english.knows("don’t"));
        assert!(!english.knows("mañana"));
        assert_eq!(english.suggest("recieve")[0], "receive");
    }
}
