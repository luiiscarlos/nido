//! The formatting of a message being written. It may come from a draft made elsewhere, and the
//! window shows it outside the frame that isolates the mail: only what nido's own buttons make
//! gets through.

use std::collections::{HashMap, HashSet};

/// What the buttons make, and the blocks the text is written in.
const TAGS: [&str; 16] = [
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
    "s",
    "strike",
    "strong",
    "u",
    "ul",
];

/// What people would miss: without it, the message does not look the same.
const MISSED: [&str; 16] = [
    "code", "del", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "img", "mark", "pre", "sub", "sup",
    "table", "tt",
];

/// The tags that do not start a line.
const INLINE: [&str; 10] = [
    "", "a", "b", "em", "font", "i", "s", "strike", "strong", "u",
];

/// The typefaces the font button offers, which are the ones that go through: any other `face` is
/// left out, since its value would reach the mail as it came.
const FONTS: [&str; 6] = [
    "Arial",
    "Georgia",
    "Verdana",
    "Courier New",
    "Times New Roman",
    "Trebuchet MS",
];

/// `face` as the list writes it, if it is one of those.
fn typeface(face: &str) -> Option<&'static str> {
    FONTS
        .into_iter()
        .find(|f| f.eq_ignore_ascii_case(face.trim()))
}

/// Blocks that `quotable` writes as a `div`. Of any other tag it keeps only what is inside.
const BLOCKS: [&str; 20] = [
    "address",
    "article",
    "aside",
    "caption",
    "center",
    "dd",
    "details",
    "dl",
    "dt",
    "figcaption",
    "figure",
    "footer",
    "header",
    "hgroup",
    "main",
    "nav",
    "pre",
    "section",
    "summary",
    "tr",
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

/// What the editor can make, and nothing else: for what is kept to be opened in it again.
pub fn clean(html: &str) -> String {
    strict(html)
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
            let missed = match attribute {
                "style" => value.split(';').any(missed_style),
                // A typeface of the list is edited, not lost.
                "face" => typeface(value).is_none(),
                _ => true,
            };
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
            ("font", HashSet::from(["face", "size"])),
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
            "face" => typeface(value).map(Into::into),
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

/// The HTML version of a message. `None`: it has no formatting, so it goes only as text.
pub fn to_send(html: &str) -> Option<String> {
    editable(html).html.map(|html| finished(&html))
}

/// Like `to_send`, followed by `intro` and the message it answers or forwards (`quote`, from
/// `quotable` or `lines`). `text`: what was written, for when `html` is missing.
pub fn to_send_quoting(html: Option<&str>, text: &str, intro: &str, quote: &str) -> Option<String> {
    let written = html.and_then(|html| editable(html).html);
    if written.is_none() && !has_format(quote) {
        return None;
    }
    let written = written.unwrap_or_else(|| lines(text));
    let intro = lines(intro);
    Some(finished(&format!(
        "{written}<div><br></div>{intro}<blockquote>{quote}</blockquote>"
    )))
}

/// `html`: already clean.
fn finished(html: &str) -> String {
    // What marks a quote in most clients; opening it again takes the style off.
    let html = html
        .replace("<blockquote>", &format!(r#"<blockquote style="{QUOTE}">"#))
        .replace(
            r#"<blockquote style="text-align"#,
            &format!(r#"<blockquote style="{QUOTE};text-align"#),
        );
    // Several spaces in a row stay as they were written.
    format!(r#"<div style="white-space:pre-wrap">{html}</div>"#)
}

/// Text as the field writes it, one block per line.
pub fn lines(text: &str) -> String {
    text.lines()
        .map(|line| match line {
            "" => "<div><br></div>".into(),
            line => format!("<div>{}</div>", escape(line)),
        })
        .collect()
}

/// A message from someone else, to quote it: with the formatting nido can edit, so a draft that
/// carries it opens again the same. Titles become bold and the rows of a table, lines.
pub fn quotable(html: &str) -> String {
    let mut builder = ammonia::Builder::default();
    builder
        // With the ones it knows by default, so that each can say that it is hidden.
        .add_tags(TAGS.into_iter().chain(BLOCKS))
        .add_clean_content_tags(["title"])
        .generic_attributes(HashSet::from(["style"]))
        .tag_attributes(HashMap::from([
            ("a", HashSet::from(["href"])),
            ("font", HashSet::from(["size"])),
        ]))
        .link_rel(None)
        .attribute_filter(|_, attribute, value| match attribute {
            "style" if hides(value) => Some("display:none".into()),
            "style" => alignment(value).map(Into::into),
            _ => Some(value.into()),
        });
    let html = builder.clean(html).to_string();
    let mut out = String::with_capacity(html.len());
    // The next space would be the first of a line, or follow another one.
    let mut skip = true;
    let mut pre = 0_usize;
    // Open tags inside something the person did not see, itself included.
    let mut hidden = 0_usize;
    // Text has its `<` and `>` escaped, also in attributes: each `<` opens a tag and a `>` ends it.
    for (i, piece) in html.split('<').enumerate() {
        let (tag, text) = match i {
            0 => ("", piece),
            _ => piece.split_once('>').unwrap_or((piece, "")),
        };
        let name = tag.split(' ').next().unwrap_or_default();
        let closes = name.starts_with('/');
        let name = name.trim_start_matches('/');
        let unseen = hidden > 0 || tag.contains(HIDDEN);
        if unseen && !matches!(name, "area" | "br" | "col" | "hr" | "img" | "wbr") {
            hidden = if closes { hidden - 1 } else { hidden + 1 };
        }
        if hidden > 0 {
            continue;
        }
        let instead = match (name, closes) {
            // The one that closes what is hidden: the text after it is seen.
            _ if unseen => "",
            ("h1" | "h2" | "h3" | "h4" | "h5" | "h6", false) => "<div><b>",
            ("h1" | "h2" | "h3" | "h4" | "h5" | "h6", true) => "</b></div>",
            ("hr", _) => "<div><br></div>",
            (name, false) if BLOCKS.contains(&name) => "<div>",
            (name, true) if BLOCKS.contains(&name) => "</div>",
            (name, _) if TAGS.contains(&name) => &format!("<{tag}>"),
            _ => "",
        };
        if name == "pre" && !unseen {
            pre = if closes {
                pre.saturating_sub(1)
            } else {
                pre + 1
            };
        }
        if matches!(name, "td" | "th") && closes && !skip {
            out.push(' ');
            skip = true;
        } else if !instead.is_empty() && !INLINE.contains(&name) {
            // The spaces between blocks mean nothing, but the message goes out with them kept.
            out.truncate(out.trim_end_matches(' ').len());
            skip = true;
        }
        out.push_str(instead);
        if pre > 0 {
            out.push_str(&text.replace('\n', "<br>"));
            skip = false;
            continue;
        }
        for c in text.chars() {
            let space = c.is_ascii_whitespace();
            if !(space && skip) {
                out.push(if space { ' ' } else { c });
            }
            skip = space;
        }
    }
    strict(&out)
}

/// What `quotable` leaves on an element that is not shown. No other attribute can say it: quotes
/// are escaped in them.
const HIDDEN: &str = "style=\"display:none\"";

fn hides(style: &str) -> bool {
    style.split(';').any(|declaration| {
        declaration.split_once(':').is_some_and(|(name, value)| {
            name.trim().eq_ignore_ascii_case("display")
                && value.trim().to_ascii_lowercase().starts_with("none")
        })
    })
}

/// The text of clean HTML, one line per block or break.
pub fn plain(html: &str) -> String {
    let mut out = String::new();
    for (i, piece) in html.split('<').enumerate() {
        let (tag, text) = match i {
            0 => ("", piece),
            _ => piece.split_once('>').unwrap_or((piece, "")),
        };
        let name = tag.split(' ').next().unwrap_or_default();
        let block = !name.is_empty() && !INLINE.contains(&name.trim_start_matches('/'));
        if name == "br" || (block && !out.is_empty() && !out.ends_with('\n')) {
            out.push('\n');
        }
        if name == "li" {
            out.push_str("- ");
        }
        out.push_str(text);
    }
    out.replace("&nbsp;", " ")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&amp;", "&")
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
    fn strike_through_and_the_typefaces_of_the_list_are_edited_not_lost() {
        for html in [
            "<strike>a</strike>",
            "<s>a</s>",
            r#"<font face="Georgia">a</font>"#,
            r#"<font face="courier new" size="4">a</font>"#,
        ] {
            let e = editable(html);
            assert!(!e.lossy && e.html.is_some(), "{html}");
        }
        assert_eq!(
            editable(r#"<font face="courier new">a</font>"#)
                .html
                .unwrap(),
            r#"<font face="Courier New">a</font>"#
        );
        // Any other typeface is left out, and the person is told.
        for face in [
            "Comic Sans MS",
            "Arial, url(https://evil.example)",
            "x\" onload=\"evil()",
        ] {
            let e = editable(&format!(r#"<font face='{face}'>a</font>"#));
            assert!(e.lossy, "{face}");
            assert!(!e.html.unwrap_or_default().contains("face"), "{face}");
        }
    }

    #[test]
    fn it_tells_when_something_is_lost() {
        for html in [
            "<table><tbody><tr><td>a</td></tr></tbody></table>",
            r#"<img src="https://t.example/p.gif">"#,
            "<h1>a</h1>",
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
            let quote = quotable(html).to_lowercase();
            assert!(!quote.contains("evil"), "{html} -> {quote}");
            let sent = to_send(html).unwrap_or_default().to_lowercase();
            assert!(!sent.contains("evil"), "{html} -> {sent}");
        }
    }

    #[test]
    fn quotes_go_out_marked_even_when_aligned() {
        for html in [
            "<blockquote>x</blockquote>",
            r#"<blockquote style="text-align:center">x</blockquote>"#,
        ] {
            let sent = to_send(html).unwrap();
            assert!(sent.contains("border-left"), "{sent}");
            assert_eq!(kept(&sent), format!("<div>{html}</div>"));
        }
    }

    /// `to_send` replaces text in clean HTML: it relies on `<` being escaped in attributes too.
    #[test]
    fn a_quote_inside_an_address_stays_inside_it() {
        let html = r#"<a href="https://a.example/<blockquote><img src=x>">x</a>"#;
        let sent = to_send(html).unwrap();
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
        let wrote = "a@x.com wrote:";
        let html = to_send_quoting(
            Some("<div><b>vale</b></div>"),
            "vale",
            wrote,
            &lines("<b>1 & 2</b>\n"),
        );
        assert_eq!(
            html.as_deref(),
            Some(
                r#"<div style="white-space:pre-wrap"><div><b>vale</b></div><div><br></div><div>a@x.com wrote:</div><blockquote style="margin:0 0 0 .8ex;border-left:1px solid #ccc;padding-left:1ex"><div>&lt;b&gt;1 &amp; 2&lt;/b&gt;</div></blockquote></div>"#
            )
        );
        // Opened again, it is the same and loses nothing.
        let again = editable(&html.unwrap());
        assert!(!again.lossy && again.html.unwrap().contains("<b>vale</b>"));

        // Nothing formatted on either side: only text. On one side is enough.
        assert_eq!(to_send_quoting(None, "a", wrote, &lines("b")), None);
        let quote = quotable("<i>b</i>");
        let html = to_send_quoting(None, "a < b", wrote, &quote).unwrap();
        assert!(html.contains("<div>a &lt; b</div>") && html.contains("<i>b</i></blockquote>"));
    }

    #[test]
    fn a_quoted_message_keeps_what_nido_can_edit() {
        for (html, kept) in [
            (
                "<html><head><title>x</title><style>p{}</style></head>\n<body>\n <p style='color:red'>Hola,\n  <b>Ana</b> </p>\n <p>y</p></body></html>",
                "<p>Hola, <b>Ana</b></p><p>y</p>",
            ),
            (
                "<table>\n<tr><td>a</td> <td>b</td></tr>\n<tr><td><div>c</div></td></tr></table>",
                "<div>a b</div><div><div>c</div></div>",
            ),
            (
                "<small style='display:none'>x<img><wbr>y</small><small>a</small><nav style='display:none'>z</nav>b",
                "ab",
            ),
            (
                "<pre>a<pre style='display:none'>x</pre>\nb\nc</pre>",
                "<div>a<br>b<br>c</div>",
            ),
            ("<h1 class=x>T</h1>z", "<div><b>T</b></div>z"),
            ("<pre>a\n  b</pre>", "<div>a<br>  b</div>"),
            (
                "<ul>\n <li>a</li>\n <li>b</li>\n</ul>",
                "<ul><li>a</li><li>b</li></ul>",
            ),
            (
                "<a href='https://a.example/?x=1&y=<td>'>a</a> <img src='https://t.example/p.gif'>b",
                r#"<a href="https://a.example/?x=1&amp;y=&lt;td&gt;">a</a> b"#,
            ),
            (
                "a<div style='color:red; DISPLAY : none !important'>x<br><p>y<span>z</span></p></div>b<br style='display:none'>c<span style='display:none'>x</span>",
                "abc",
            ),
            (
                r#"<a href='https://a.example/?style="display:none"'>a</a>"#,
                r#"<a href="https://a.example/?style=&quot;display:none&quot;">a</a>"#,
            ),
            (
                "<div style='margin:0;text-align:center'><font size=5 color=red>a</font></div>",
                r#"<div style="text-align:center"><font size="5">a</font></div>"#,
            ),
            ("a&nbsp; b &lt;td&gt;", "a&nbsp; b &lt;td&gt;"),
        ] {
            let quote = quotable(html);
            assert_eq!(quote, kept);
            assert!(!editable(&quote).lossy);
        }
    }

    #[test]
    fn a_message_with_only_html_has_a_text_too() {
        let quote = quotable(
            "<h1>T</h1><p>a &amp;lt; b<br>c</p><ul><li>d</li></ul><div><div>e&nbsp;f</div></div>",
        );
        assert_eq!(plain(&quote), "T\na &lt; b\nc\n- d\ne f\n");
    }
}
