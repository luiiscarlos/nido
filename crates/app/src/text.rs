//! Text from the outside (senders, subjects) is not trusted before it is shown.

/// Removes control characters and the bidirectional or zero-width ones: a hostile subject could give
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
                        | '\u{feff}'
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
    fn it_drops_bidi_and_zero_width_characters() {
        assert_eq!(printable("a\u{202e}b\u{200b}c\u{2066}d\u{feff}"), "abcd");
    }
}
