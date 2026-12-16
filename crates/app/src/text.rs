//! Text from the outside (senders, subjects) is not trusted before it is shown.

/// Removes control characters and the bidirectional, zero-width, joiner, variation-selector and
/// tag characters (the last ones hide text): a hostile subject could give
/// orders to a terminal or reverse what the person sees.
pub fn printable(text: &str) -> String {
    text.chars().filter(|&c| !hidden(c)).collect()
}

fn hidden(c: char) -> bool {
    c.is_control()
        || matches!(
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
}

/// Plain text of a message body: like `printable`, but it keeps line breaks and tabs (`\r` is dropped).
pub fn body_text(text: &str) -> String {
    text.chars()
        .filter(|&c| c == '\n' || c == '\t' || !hidden(c))
        .collect()
}

/// HTML of a message made safe to show: no scripts, styles, comments, forms or frames, no images
/// (nothing is fetched from the network, which would tell the sender that it was read), and no
/// links (nothing in the message can take the person anywhere). What is left is structure and text.
pub fn sanitize_html(html: &str) -> String {
    ammonia::Builder::default()
        .rm_tags(["img"])
        .rm_tag_attributes("a", ["href"])
        .strip_comments(true)
        .clean(html)
        .to_string()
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

    #[test]
    fn body_text_keeps_lines_and_drops_the_dangerous() {
        assert_eq!(body_text("a\r\nb\tc\u{1b}[0m\u{202e}d"), "a\nb\tc[0md");
    }

    #[test]
    fn sanitize_html_removes_active_content_remote_images_and_links() {
        let out = sanitize_html(
            r#"<p onclick="x()">Hola <b>mundo</b></p><script>alert(1)</script><style>p{}</style>
            <img src="https://track.example/p.gif"><a href="https://evil.example">pincha</a>
            <iframe src="https://evil.example"></iframe><form action="/x"><input></form><!-- c -->"#,
        );
        for bad in [
            "script", "onclick", "style", "img", "href", "evil", "iframe", "form", "input", "<!--",
        ] {
            assert!(!out.contains(bad), "{bad} in {out}");
        }
        assert!(out.contains("Hola <b>mundo</b>") && out.contains("pincha"));
    }
}
