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

/// HTML of a message made safe to show: no scripts, styles, comments, forms or frames. Links keep
/// only absolute web or mail addresses (the window asks before opening one). Images are removed
/// unless `images` is set, because fetching them tells the sender that the message was read; even
/// then only `https` ones stay.
pub fn sanitize_html(html: &str, images: bool) -> String {
    let mut builder = ammonia::Builder::default();
    builder
        .url_schemes(["http", "https", "mailto"].into())
        .url_relative(ammonia::UrlRelative::Deny)
        .attribute_filter(|tag, attribute, value| {
            let insecure = tag == "img"
                && attribute == "src"
                && !value.to_ascii_lowercase().starts_with("https://");
            (!insecure).then(|| value.into())
        })
        .strip_comments(true);
    if !images {
        builder.rm_tags(["img"]);
    }
    builder.clean(html).to_string()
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
    fn sanitize_html_removes_active_content_and_remote_images() {
        let out = sanitize_html(
            r#"<p onclick="x()">Hola <b>mundo</b></p><script>alert(1)</script><style>p{}</style>
            <img src="https://track.example/p.gif">
            <iframe src="https://evil.example"></iframe><form action="/x"><input></form><!-- c -->"#,
            false,
        );
        for bad in [
            "script", "onclick", "style", "img", "evil", "iframe", "form", "input", "<!--",
        ] {
            assert!(!out.contains(bad), "{bad} in {out}");
        }
        assert!(out.contains("Hola <b>mundo</b>"));
    }

    #[test]
    fn only_web_and_mail_links_survive() {
        for (href, kept) in [
            ("https://a.example/x", true),
            ("mailto:a@example.com", true),
            ("javascript:alert(1)", false),
            ("file:///c:/x", false),
            ("ms-msdt:x", false),
            ("data:text/html,x", false),
            ("/relative", false),
        ] {
            let out = sanitize_html(&format!(r#"<a href="{href}">x</a>"#), false);
            assert_eq!(out.contains("href"), kept, "{href} -> {out}");
        }
    }

    #[test]
    fn images_on_request_are_https_only() {
        let out = sanitize_html(r#"<img src="https://a.example/1.png">"#, true);
        assert!(out.contains("https://a.example/1.png"));
        for src in ["http://a.example/1.png", "file:///x.png", "/x.png", "cid:x"] {
            let out = sanitize_html(&format!(r#"<img src="{src}">"#), true);
            assert!(!out.contains("src"), "{src} -> {out}");
        }
    }
}
