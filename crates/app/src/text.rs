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

/// What a sender may style: text, colours, sizes, spacing and borders. Nothing that takes an
/// element out of its place (`position`, `transform`, `z-index`) or loads anything.
const STYLE_PROPERTIES: [&str; 59] = [
    "background-color",
    "border",
    "border-bottom",
    "border-bottom-color",
    "border-bottom-style",
    "border-bottom-width",
    "border-collapse",
    "border-color",
    "border-left",
    "border-left-color",
    "border-left-style",
    "border-left-width",
    "border-radius",
    "border-right",
    "border-right-color",
    "border-right-style",
    "border-right-width",
    "border-spacing",
    "border-style",
    "border-top",
    "border-top-color",
    "border-top-style",
    "border-top-width",
    "border-width",
    "clear",
    "color",
    "direction",
    "display",
    "float",
    "font-family",
    "font-size",
    "font-style",
    "font-weight",
    "height",
    "letter-spacing",
    "line-height",
    "list-style-type",
    "margin",
    "margin-bottom",
    "margin-left",
    "margin-right",
    "margin-top",
    "max-height",
    "max-width",
    "min-width",
    "overflow",
    "overflow-wrap",
    "padding",
    "padding-bottom",
    "padding-left",
    "padding-right",
    "padding-top",
    "table-layout",
    "text-align",
    "text-decoration",
    "text-transform",
    "vertical-align",
    "white-space",
    "width",
];

/// The declarations of a `style` attribute whose value is plain: the only functions are colours, so
/// there is no `url()` (it would tell the sender that the message was read), and there are no
/// escapes to write one differently. Heights relative to the window are dropped too: the frame
/// grows with its content, so they would never settle. `ammonia` then filters the names.
fn plain_style(style: &str) -> String {
    let plain = |value: &str| {
        !value.contains('\\')
            && !["vh", "vmin", "vmax", "vb", "cqh", "cqb", "cqmin", "cqmax"]
                .iter()
                .any(|u| value.contains(u))
            && value.match_indices('(').all(|(at, _)| {
                let before = &value[..at];
                ["rgb", "rgba", "hsl", "hsla"].iter().any(|f| {
                    before.strip_suffix(f).is_some_and(|rest| {
                        !rest.ends_with(|c: char| c.is_alphanumeric() || c == '-')
                    })
                })
            })
    };
    style
        .split(';')
        .filter_map(|declaration| {
            let (name, value) = declaration.split_once(':')?;
            let (name, value) = (name.trim().to_ascii_lowercase(), value.trim());
            // Split inside a comment or a string, the name could carry what the value may not.
            let named = name.bytes().all(|b| b.is_ascii_lowercase() || b == b'-');
            // The shorthand is how most mail sets a colour: it goes first, and the rest is ignored.
            let (name, value) = match name.as_str() {
                "background" => ("background-color", leading_color(value)),
                name => (name, value),
            };
            (named
                && (name, value) != ("background-color", "none")
                && plain(&value.to_ascii_lowercase()))
            .then(|| format!("{name}:{value}"))
        })
        .collect::<Vec<_>>()
        .join(";")
}

/// First value of a `background`: up to the parenthesis of a colour function or to the first space.
fn leading_color(value: &str) -> &str {
    let first = value.split_whitespace().next().unwrap_or("");
    match (first.contains('('), value.find(')')) {
        (true, Some(end)) => &value[..=end],
        _ => first,
    }
}

/// Whether sanitised HTML sets colours of its own, and so needs the light page it was written for.
/// Attributes come out of the sanitiser in double quotes, so links and text do not count.
pub fn has_own_colors(html: &str) -> bool {
    html.contains("color=\"")
        || html.split("style=\"").skip(1).any(|rest| {
            rest.split('"')
                .next()
                .is_some_and(|css| css.contains("color:"))
        })
}

/// HTML of a message made safe to show: no scripts, style sheets, comments, forms or frames, and
/// only the inline styles of `STYLE_PROPERTIES`. Links keep
/// only absolute web or mail addresses (the window asks before opening one). Images are removed
/// unless `images` is set, because fetching them tells the sender that the message was read; even
/// then only `https` ones stay.
pub fn sanitize_html(html: &str, images: bool) -> String {
    let mut builder = ammonia::Builder::default();
    builder
        .url_schemes(["http", "https", "mailto"].into())
        .url_relative(ammonia::UrlRelative::Deny)
        .add_tags(["font"])
        .add_generic_attributes(["style", "align", "valign", "bgcolor", "width", "height"])
        .add_tag_attributes("table", ["border", "cellpadding", "cellspacing"])
        .add_tag_attributes("font", ["color", "face", "size"])
        .filter_style_properties(STYLE_PROPERTIES.into())
        .attribute_filter(|tag, attribute, value| {
            if attribute == "style" {
                return Some(plain_style(value).into());
            }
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
    fn safe_inline_styles_survive() {
        let style = |css: &str| sanitize_html(&format!(r#"<p style='{css}'>x</p>"#), true);
        for (css, kept) in [
            ("color:red", "color:red"),
            ("COLOR: RGB(1, 2, 3)", "color:"),
            ("background: #fff", "background-color:"),
            ("background:#fff none repeat", "background-color:#fff\""),
            (
                "background:#fff url(https://t.example/p.gif)",
                "background-color:#fff\"",
            ),
            ("background:rgb(1, 2, 3) none", "background-color:rgb("),
            ("width:600px;position:fixed;padding:4px", "padding:"),
            ("font-family:\"Segoe UI\",Arial", "font-family:"),
            ("display:none", "display:none"),
        ] {
            assert!(style(css).contains(kept), "{css} -> {}", style(css));
        }
        let table = r##"<table bgcolor="#eeeeee" width="600" cellpadding="0"><tbody><tr><td valign="top"><font color="red">x</font></td></tr></tbody></table>"##;
        let out = sanitize_html(table, false);
        for kept in ["bgcolor", "width", "cellpadding", "valign", "<font color"] {
            assert!(out.contains(kept), "{kept} in {out}");
        }
    }

    #[test]
    fn styles_never_load_anything_nor_leave_their_place() {
        for css in [
            "background:url(https://t.example/p.gif)",
            "background-color:red url(https://t.example/p.gif)",
            "background-image:url(https://t.example/p.gif)",
            "BACKGROUND:URL(https://t.example/p.gif)",
            r"background:u\72l(https://t.example/p.gif)",
            "background:u/**/rl(https://t.example/p.gif)",
            "background:image-set(\"https://t.example/p.gif\" 1x)",
            "color:red;background:/*;*/url(https://t.example/p.gif)",
            "font-family:\"a;background:url(https://t.example/p.gif)\"",
            "list-style:url(https://t.example/p.gif)",
            "position:fixed",
            "z-index:9",
            "transform:scale(9)",
            "content:\"x\"",
            "height:100vh",
            "height:100cqh",
            "min-width:9cqmax",
            "background:none",
            "width:expression(alert(1))",
            "--x:url(https://t.example/p.gif)",
        ] {
            // Even when the person asked for the images.
            let out = sanitize_html(&format!("<p style='{css}'>x</p>"), true).to_lowercase();
            for bad in [
                "t.example",
                "url",
                "image",
                "position",
                "z-index",
                "transform",
                "content",
                "vh",
                "cq",
                "background",
                "expression",
            ] {
                assert!(!out.contains(bad), "{css} -> {out}");
            }
        }
        let out = sanitize_html(
            r#"<table background="https://t.example/p.gif"><tbody><tr><td background="https://t.example/p.gif">x</td></tr></tbody></table>"#,
            true,
        );
        assert!(!out.contains("t.example"), "{out}");
    }

    #[test]
    fn only_messages_with_colours_need_a_light_page() {
        let own = |html: &str| has_own_colors(&sanitize_html(html, false));
        assert!(own("<p style='color:black'>x</p>"));
        assert!(own("<table bgcolor='#fff'><tr><td>x</td></tr></table>"));
        assert!(!own(
            "<a href='https://a.example/?color=red'>color: red</a>"
        ));
        assert!(!own(
            "<p style='margin:0;font-size:14px'>x</p><a href='https://a.example'>y</a>"
        ));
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
