//! Signatures: what is kept is clean, and how one goes into a message before its quote.

use nido_domain::error::{Error, Result};
use nido_domain::model::{AccountId, Signature};
use nido_domain::ports::Signatures;

use crate::format;
use crate::text::printable;

/// Most of HTML that is cleaned: the store limits what is kept, which is less.
const MAX_INPUT: usize = 256 << 10;

/// Keeps a signature as the editor makes it and nothing else: no images, classes nor styles, so
/// nothing in it loads or runs. `id`: `None` makes a new one. Returns its id.
pub fn save<S: Signatures>(
    store: &S,
    account: &AccountId,
    id: Option<i64>,
    name: &str,
    html: &str,
) -> Result<i64> {
    if html.len() > MAX_INPUT {
        return Err(Error::Storage("invalid signature: too big".into()));
    }
    let name = printable(name);
    store.save_signature(account, id, name.trim(), &format::clean(html))
}

/// What a message says with the signature after it: the text and the HTML (if either has
/// formatting; the callers decide what goes). The signature is under what was written, where the
/// quote of a reply is added afterwards.
pub fn signed(text: &str, html: Option<&str>, signature: &Signature) -> (String, Option<String>) {
    let written = text.trim_end();
    let plain = format::plain(&signature.html);
    let text = format!("{written}\n\n-- \n{}", plain.trim_end());
    let html = html.map_or_else(|| format::lines(written), String::from);
    let html = format!("{html}<div><br></div><div>-- </div>{}", signature.html);
    (text, Some(html))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn signature(html: &str) -> Signature {
        Signature {
            id: 1,
            name: "Personal".into(),
            html: html.into(),
            default: true,
        }
    }

    #[test]
    fn the_signature_goes_under_the_text_with_its_separator() {
        let (text, html) = signed(
            "Hola\n",
            None,
            &signature("<div>Ana</div><div><b>Gil</b></div>"),
        );
        assert_eq!(text, "Hola\n\n-- \nAna\nGil");
        let html = html.unwrap();
        assert!(html.starts_with("<div>Hola</div>"), "{html}");
        assert!(
            html.ends_with("<div>-- </div><div>Ana</div><div><b>Gil</b></div>"),
            "{html}"
        );
        // With written formatting, it is kept as it is.
        let (_, html) = signed("Hola", Some("<div><i>Hola</i></div>"), &signature("x"));
        assert!(
            html.unwrap()
                .starts_with("<div><i>Hola</i></div><div><br></div>")
        );
    }

    #[test]
    fn a_signature_is_kept_clean() {
        struct Keeps(std::cell::RefCell<String>);
        impl Signatures for Keeps {
            fn signatures(&self, _: &AccountId) -> Result<Vec<Signature>> {
                unimplemented!()
            }
            fn signature(&self, _: &AccountId, _: i64) -> Result<Option<Signature>> {
                unimplemented!()
            }
            fn save_signature(
                &self,
                _: &AccountId,
                _: Option<i64>,
                name: &str,
                html: &str,
            ) -> Result<i64> {
                *self.0.borrow_mut() = format!("{name}|{html}");
                Ok(1)
            }
            fn delete_signature(&self, _: &AccountId, _: i64) -> Result<()> {
                unimplemented!()
            }
            fn set_default_signature(&self, _: &AccountId, _: Option<i64>) -> Result<()> {
                unimplemented!()
            }
        }
        let store = Keeps(Default::default());
        let huge = "x".repeat(MAX_INPUT + 1);
        assert!(save(&store, &AccountId("a".into()), None, "n", &huge).is_err());
        assert!(store.0.borrow().is_empty());
        let hostile = r#"<b onclick="x()">Ana</b><img src="https://t.example/p.png"><script>x()</script><a href="javascript:x()">y</a><a href="https://a.example">ok</a>"#;
        save(
            &store,
            &AccountId("a".into()),
            None,
            " Per\u{202e}sonal ",
            hostile,
        )
        .unwrap();
        let kept = store.0.borrow().clone();
        assert!(kept.starts_with("Personal|"), "{kept}");
        for bad in ["onclick", "<img", "script", "javascript:", "t.example"] {
            assert!(!kept.contains(bad), "{bad}: {kept}");
        }
        assert!(
            kept.contains("<b>Ana</b>") && kept.contains(r#"href="https://a.example""#),
            "{kept}"
        );
    }
}
