//! The formatting of a message being written. It may come from a draft made elsewhere, and the
//! window shows it outside the frame that isolates the mail: only what nido's own buttons make
//! gets through.

use std::collections::{HashMap, HashSet};

/// What the buttons make, and the blocks the text is written in.
const TAGS: [&str; 14] = [
    "a",
    "b",
    "blockquote",
    "br",
    "div",
    "em",
    "font",
    "i",
    "li",
    "ol",
    "p",
    "strong",
    "u",
    "ul",
];

/// What people would miss: without it, the message does not look the same.
const MISSED: [&str; 18] = [
    "code", "del", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "img", "mark", "pre", "s", "strike",
    "sub", "sup", "table", "tt",
];

const QUOTE: &str = "margin:0 0 0 .8ex;border-left:1px solid #ccc;padding-left:1ex";

/// A draft that nido can go on writing.
pub struct Editable {
    /// `None`: it has no formatting, the text is enough.
    pub html: Option<String>,
    /// Something was left out that nido cannot edit.
    pub lossy: bool,
}

/// Keeps of `html` what nido can edit: bold, italics, underline, sizes, alignment, lists, links and
/// quotes. No images, classes, colours nor any other style, so nothing in it loads or runs.
pub fn editable(html: &str) -> Editable {
    let lossy = loses(html);
    let html = strict(html);
    Editable {
        html: has_format(&html).then_some(html),
        lossy,
    }
}

/// Leaves only the attributes that people would miss, so any that is left tells. The result is
/// looked at and thrown away.
fn loses(html: &str) -> bool {
    let mut builder = ammonia::Builder::default();
    builder
        .tags(TAGS.into_iter().chain(MISSED).chain(["span"]).collect())
        .generic_attributes(HashSet::from(["bgcolor", "style"]))
        .tag_attributes(HashMap::from([("font", HashSet::from(["color", "face"]))]))
        .link_rel(None)
        .attribute_filter(|_, attribute, value| {
            let missed = attribute != "style" || value.split(';').any(missed_style);
            missed.then(|| value.into())
        });
    // Text has its `<` escaped, so each one opens a tag.
    tags(&builder.clean(html).to_string())
        .any(|(name, attributes)| MISSED.contains(&name) || !attributes.is_empty())
}

fn missed_style(declaration: &str) -> bool {
    declaration.split_once(':').is_some_and(|(name, _)| {
        let name = name.trim().to_ascii_lowercase();
        name == "color"
            || name.starts_with("background")
            || name == "font-family"
            || name == "font-size"
    })
}

fn strict(html: &str) -> String {
    let mut builder = ammonia::Builder::default();
    builder
        .tags(TAGS.into())
        .generic_attributes(HashSet::new())
        .tag_attributes(HashMap::from([
            ("a", HashSet::from(["href"])),
            ("blockquote", HashSet::from(["style"])),
            ("div", HashSet::from(["style"])),
            ("font", HashSet::from(["size"])),
            ("li", HashSet::from(["style"])),
            ("p", HashSet::from(["style"])),
        ]))
        .url_schemes(["http", "https", "mailto"].into())
        .url_relative(ammonia::UrlRelative::Deny)
        .link_rel(None)
        .attribute_filter(|_, attribute, value| match attribute {
            "style" => alignment(value).map(Into::into),
            "size" => {
                matches!(value, "1" | "2" | "3" | "4" | "5" | "6" | "7").then(|| value.into())
            }
            _ => Some(value.into()),
        });
    builder.clean(html).to_string()
}

/// The only style that stays, written again from a list of its own.
fn alignment(style: &str) -> Option<&'static str> {
    style.split(';').rev().find_map(|declaration| {
        let (name, value) = declaration.split_once(':')?;
        if !name.trim().eq_ignore_ascii_case("text-align") {
            return None;
        }
        match value.trim().to_ascii_lowercase().as_str() {
            "left" | "start" => Some("text-align:left"),
            "center" => Some("text-align:center"),
            "right" | "end" => Some("text-align:right"),
            "justify" => Some("text-align:justify"),
            _ => None,
        }
    })
}

/// The tags of sanitised HTML: their names, and what follows up to the `>`.
fn tags(html: &str) -> impl Iterator<Item = (&str, &str)> {
    html.split('<').skip(1).map(|rest| {
        let tag = rest.split('>').next().unwrap_or_default();
        tag.split_once(' ').unwrap_or((tag, ""))
    })
}

/// Whether it is more than lines of text.
fn has_format(html: &str) -> bool {
    tags(html).any(|(name, rest)| {
        let name = name.trim_start_matches('/');
        !matches!(name, "br" | "div" | "p")
            || (rest.contains("text-align") && !rest.contains("left"))
    })
}

/// The HTML version of a message: what was written and, after it, what `text` adds to `written`
/// (the quote), line by line. `None`: it has no formatting, so it goes only as text.
pub fn to_send(html: &str, written: &str, text: &str) -> Option<String> {
    let html = editable(html).html?;
    // What marks a quote in most clients; opening it again takes the style off.
    let html = html
        .replace("<blockquote>", &format!(r#"<blockquote style="{QUOTE}">"#))
        .replace(
            r#"<blockquote style="text-align"#,
            &format!(r#"<blockquote style="{QUOTE};text-align"#),
        );
    let quote: String = text
        .strip_prefix(written)
        .unwrap_or_default()
        .trim_end_matches('\n')
        .split('\n')
        // Up to the first break is the end of the last line written.
        .skip(1)
        .map(|line| match line {
            "" => "<div><br></div>".into(),
            line => format!("<div>{}</div>", escape(line)),
        })
        .collect();
    // Several spaces in a row stay as they were written.
    Some(format!(
        r#"<div style="white-space:pre-wrap">{html}{quote}</div>"#
    ))
}

fn escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn kept(html: &str) -> String {
        editable(html).html.unwrap_or_default()
    }

    #[test]
    fn what_the_buttons_make_survives() {
        for html in [
            "<div>a <b>b</b> <i>c</i> <u>d</u></div>",
            r#"<div><font size="5">a</font></div>"#,
            r#"<div style="text-align:center">a</div>"#,
            "<ul><li>a</li></ul><ol><li>b</li></ol>",
            r#"<a href="https://a.example/x?y=1">a</a>"#,
            r#"<a href="mailto:a@example.com">a</a>"#,
            "<blockquote>a</blockquote>",
        ] {
            let e = editable(html);
            assert_eq!(e.html.as_deref(), Some(html));
            assert!(!e.lossy, "{html}");
        }
        assert_eq!(
            kept(r#"<div style="text-align: JUSTIFY; margin: 4px">a</div>"#),
            r#"<div style="text-align:justify">a</div>"#
        );
    }

    #[test]
    fn plain_lines_are_not_formatting() {
        for html in [
            "",
            "a",
            "<div>a</div><div><br></div><p>b</p>",
            r#"<div style="text-align: left;">a</div>"#,
            r#"<div class="gmail_default" dir="ltr"><span>a &lt;b&gt;</span></div>"#,
        ] {
            let e = editable(html);
            assert!(e.html.is_none() && !e.lossy, "{html}");
        }
    }

    #[test]
    fn it_tells_when_something_is_lost() {
        for html in [
            "<table><tbody><tr><td>a</td></tr></tbody></table>",
            r#"<img src="https://t.example/p.gif">"#,
            "<h1>a</h1>",
            "<s>a</s>",
            r#"<font color="red">a</font>"#,
            r#"<font face="serif">a</font>"#,
            r#"<span style="color: red">a</span>"#,
            r#"<div style="BACKGROUND:#fff">a</div>"#,
            r#"<span style="font-size:20px">a</span>"#,
        ] {
            assert!(editable(html).lossy, "{html}");
        }
    }

    #[test]
    fn nothing_hostile_survives() {
        for html in [
            "<script>evil()</script>",
            "<img src=x onerror=evil()>",
            "<svg onload=evil()><script>evil()</script></svg>",
            "<math><mtext><table><mglyph><style><img src=x onerror=evil()>",
            "<noscript><p title=\"</noscript><img src=x onerror=evil()>\">",
            "<iframe src='https://evil.example'></iframe>",
            "<style>@import 'https://evil.example'</style>",
            "<link rel=stylesheet href='https://evil.example'>",
            "<base href='https://evil.example'>",
            "<meta http-equiv=refresh content='0;url=https://evil.example'>",
            "<form action='https://evil.example'><input name=evil><button>x</button></form>",
            "<b onclick='evil()' onmouseover=evil() id=evil class=evil name=evil>x</b>",
            "<b style='background:url(https://evil.example)'>x</b>",
            "<div style='text-align:center;background:url(https://evil.example)'>x</div>",
            "<div style='text-align:url(https://evil.example)'>x</div>",
            "<div style='text-align:center\";evil:1'>x</div>",
            "<div style='position:fixed;inset:0;z-index:9;content:\"evil\"'>x</div>",
            "<font size='9 evil' color=evil face=evil>x</font>",
            "<a href='javascript:evil()'>x</a>",
            "<a href='JaVaScRiPt&colon;evil()'>x</a>",
            "<a href=' &#1;javascript:evil()'>x</a>",
            "<a href='data:text/html,evil'>x</a>",
            "<a href='file:///evil'>x</a>",
            "<a href='//evil.example'>x</a>",
            "<a href='/evil'>x</a>",
            "<a href='https://a.example' target=evil ping='https://evil.example' download=evil>x</a>",
            "<!--evil--><b>x</b>",
            "<b contenteditable=false data-evil=1 autofocus onfocus=evil()>x</b>",
        ] {
            let out = kept(html).to_lowercase();
            for bad in ["evil", "script", "<img", "url(", "position", " on"] {
                assert!(!out.contains(bad), "{bad}: {html} -> {out}");
            }
            let sent = to_send(html, "", "").unwrap_or_default().to_lowercase();
            assert!(!sent.contains("evil"), "{html} -> {sent}");
        }
    }

    #[test]
    fn quotes_go_out_marked_even_when_aligned() {
        for html in [
            "<blockquote>x</blockquote>",
            r#"<blockquote style="text-align:center">x</blockquote>"#,
        ] {
            let sent = to_send(html, "", "").unwrap();
            assert!(sent.contains("border-left"), "{sent}");
            assert_eq!(kept(&sent), format!("<div>{html}</div>"));
        }
    }

    /// `to_send` replaces text in clean HTML: it relies on `<` being escaped in attributes too.
    #[test]
    fn a_quote_inside_an_address_stays_inside_it() {
        let html = r#"<a href="https://a.example/<blockquote><img src=x>">x</a>"#;
        let sent = to_send(html, "", "").unwrap();
        assert!(
            !sent.contains("<img") && !sent.contains("<blockquote"),
            "{sent}"
        );
    }

    #[test]
    fn cleaning_twice_changes_nothing() {
        let html = r#"<div style="text-align:center"><b>a &amp; b</b></div><a href="https://a.example/?a=1&amp;b=2">x</a>"#;
        assert_eq!(kept(html), html);
        assert_eq!(kept(&kept(html)), html);
    }

    #[test]
    fn it_sends_the_quote_after_what_was_written() {
        let html = to_send(
            "<div><b>vale</b></div>",
            "vale",
            "vale\n\na@x.com wrote:\n> <b>1 & 2</b>\n>\n",
        );
        assert_eq!(
            html.as_deref(),
            Some(
                r#"<div style="white-space:pre-wrap"><div><b>vale</b></div><div><br></div><div>a@x.com wrote:</div><div>&gt; &lt;b&gt;1 &amp; 2&lt;/b&gt;</div><div>&gt;</div></div>"#
            )
        );
        assert_eq!(to_send("<div>vale</div>", "vale", "vale\n\n> x"), None);
        // Opened again, it is the same and loses nothing.
        let again = editable(&html.unwrap());
        assert!(!again.lossy && again.html.unwrap().contains("<b>vale</b>"));
    }
}
