//! Text from the outside (senders, subjects) is not trusted before it is shown.

/// Removes control characters and the bidirectional, zero-width, joiner, variation-selector and
/// tag characters (the last ones hide text): a hostile subject could give
/// orders to a terminal or reverse what the person sees.
pub fn printable(text: &str) -> String {
    text.chars()
        .filter(|&c| {
            !c.is_control()
                && !matches!(
                    c,
                    '\u{200b}'..='\u{200f}'
                        | '\u{202a}'..='\u{202e}'
                        | '\u{2066}'..='\u{2069}'
                        | '\u{2028}'..='\u{2029}'
                        | '\u{2060}'..='\u{2064}'
                        | '\u{feff}'
                        | '\u{fe00}'..='\u{fe0f}'
                        | '\u{e0000}'..='\u{e007f}'
                )
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_drops_terminal_sequences_and_keeps_letters() {
        assert_eq!(printable("a\u{1b}]0;x\u{7}\u{9b}b ñ"), "a]0;xb ñ");
    }

    #[test]
    fn it_drops_invisible_joiners_selectors_and_unicode_tags() {
        assert_eq!(printable("a\u{2060}b\u{fe0f}c\u{e0041}d\u{2028}e"), "abcde");
    }

    #[test]
    fn it_drops_bidi_and_zero_width_characters() {
        assert_eq!(printable("a\u{202e}b\u{200b}c\u{2066}d\u{feff}"), "abcd");
    }
}
