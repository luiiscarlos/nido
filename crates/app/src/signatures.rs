//! Signatures: what is kept is clean, and how one goes into a message before its quote.

use nido_domain::error::{Error, Result};
use nido_domain::model::{AccountId, OutgoingAttachment, Signature, SignatureImage};
use nido_domain::ports::{SignatureTemplates, Signatures};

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

/// Keeps a design with holes `{{like this}}`, clean as a signature is: the holes are text and
/// stay. Returns its id.
pub fn save_template<S: SignatureTemplates>(
    store: &S,
    account: &AccountId,
    name: &str,
    html: &str,
) -> Result<i64> {
    if html.len() > MAX_INPUT {
        return Err(Error::Storage("invalid signature: too big".into()));
    }
    let name = printable(name);
    store.save_signature_template(account, name.trim(), &format::clean(html))
}

/// Keeps the picture of a signature, if it is one that can go in a message (see `image`).
/// `None` takes it away.
pub fn set_image<S: Signatures>(
    store: &S,
    account: &AccountId,
    id: i64,
    data: Option<&[u8]>,
) -> Result<()> {
    let image = data.map(crate::image::accept).transpose()?;
    store.set_signature_image(account, id, image.as_ref())
}

/// What a message says with the signature after it: the text and the HTML (if either has
/// formatting; the callers decide what goes). The signature is under what was written, where the
/// quote of a reply is added afterwards. `place`: if the signature has a picture, a word that
/// holds its place in the HTML, for `embed` to turn into the picture once the HTML is clean (the
/// clean HTML has no pictures). It is in italics so that the message has an HTML part even if
/// nothing else in it has formatting.
pub fn signed(
    text: &str,
    html: Option<&str>,
    signature: &Signature,
    place: Option<&str>,
) -> (String, Option<String>) {
    let written = text.trim_end();
    let plain = format::plain(&signature.html);
    let text = format!("{written}\n\n-- \n{}", plain.trim_end());
    let html = html.map_or_else(|| format::lines(written), String::from);
    let picture = place
        .map(|p| format!("<div><i>{p}</i></div>"))
        .unwrap_or_default();
    let html = format!(
        "{html}<div><br></div><div>-- </div>{}{picture}",
        signature.html
    );
    (text, Some(html))
}

/// The HTML without the word that held the place of the picture, for when it cannot be shown.
pub fn without_place(html: &str, place: &str) -> String {
    html.replacen(&format!("<div><i>{place}</i></div>"), "", 1)
}

/// The HTML of a message that carried the picture of a signature, without the picture: what is
/// opened again to be edited has no place for it.
pub fn without_picture(html: &str, content_id: &str) -> String {
    html.replace(
        &format!(r#"<div><img src="cid:{content_id}" alt=""></div>"#),
        "",
    )
}

/// The picture of a signature as it goes inside the message, and what the HTML says to show it.
/// `content_id`: what names it in the message; `place`: what was given to `signed`.
pub fn embed(
    html: &str,
    place: &str,
    content_id: &str,
    image: &SignatureImage,
) -> Option<(String, OutgoingAttachment)> {
    let extension = match image.content_type.as_str() {
        "image/png" => "png",
        "image/jpeg" => "jpg",
        "image/gif" => "gif",
        _ => return None,
    };
    let marker = format!("<div><i>{place}</i></div>");
    // Without its place in the HTML there is nothing to show it: the caller drops the word.
    if !html.contains(&marker) {
        return None;
    }
    let html = html.replacen(
        &marker,
        &format!(r#"<div><img src="cid:{content_id}" alt=""></div>"#),
        1,
    );
    let file = OutgoingAttachment {
        filename: format!("signature.{extension}"),
        content_type: image.content_type.clone(),
        data: image.data.clone(),
        content_id: Some(content_id.into()),
    };
    Some((html, file))
}

#[cfg(test)]
mod tests {
    use super::*;
    use nido_domain::model::SignatureTemplate;

    fn signature(html: &str) -> Signature {
        Signature {
            id: 1,
            name: "Personal".into(),
            html: html.into(),
            default: true,
            image: false,
        }
    }

    #[test]
    fn the_signature_goes_under_the_text_with_its_separator() {
        let (text, html) = signed(
            "Hola\n",
            None,
            &signature("<div>Ana</div><div><b>Gil</b></div>"),
            None,
        );
        assert_eq!(text, "Hola\n\n-- \nAna\nGil");
        let html = html.unwrap();
        assert!(html.starts_with("<div>Hola</div>"), "{html}");
        assert!(
            html.ends_with("<div>-- </div><div>Ana</div><div><b>Gil</b></div>"),
            "{html}"
        );
        // With written formatting, it is kept as it is.
        let (_, html) = signed(
            "Hola",
            Some("<div><i>Hola</i></div>"),
            &signature("x"),
            None,
        );
        assert!(
            html.unwrap()
                .starts_with("<div><i>Hola</i></div><div><br></div>")
        );
    }

    #[test]
    fn the_picture_goes_where_the_signature_ends_once_the_html_is_clean() {
        let image = SignatureImage {
            content_type: "image/png".into(),
            data: b"png".to_vec(),
        };
        let (text, html) = signed("Hola", None, &signature("<div>Ana</div>"), Some("sig42"));
        // The text knows nothing of it.
        assert_eq!(text, "Hola\n\n-- \nAna");
        // The clean HTML has no pictures, but keeps the word that holds the place.
        let clean = format::to_send(&html.unwrap()).unwrap();
        assert!(clean.contains("<div><i>sig42</i></div>"), "{clean}");
        let (html, file) = embed(&clean, "sig42", "sig42@nido", &image).unwrap();
        assert!(
            html.contains(r#"<div>Ana</div><div><img src="cid:sig42@nido" alt=""></div>"#),
            "{html}"
        );
        assert!(!html.contains("sig42</i>"));
        assert_eq!(file.content_id.as_deref(), Some("sig42@nido"));
        assert_eq!(file.filename, "signature.png");
        // Only the three kinds of picture are given a name.
        let svg = SignatureImage {
            content_type: "image/svg+xml".into(),
            data: vec![],
        };
        assert!(embed(&clean, "sig42", "x", &svg).is_none());
        // Nor without the word that holds its place.
        assert!(embed("<div>Hola</div>", "sig42", "x", &image).is_none());
        // And it can be taken out again.
        let (shown, _) = embed(&clean, "sig42", "sig42@nido", &image).unwrap();
        assert_eq!(
            without_picture(&shown, "sig42@nido"),
            without_place(&clean, "sig42")
        );
    }

    #[test]
    fn a_design_is_kept_clean_with_its_holes() {
        struct Keeps(std::cell::RefCell<String>);
        impl SignatureTemplates for Keeps {
            fn signature_templates(&self, _: &AccountId) -> Result<Vec<SignatureTemplate>> {
                unimplemented!()
            }
            fn save_signature_template(
                &self,
                _: &AccountId,
                name: &str,
                html: &str,
            ) -> Result<i64> {
                *self.0.borrow_mut() = format!("{name}|{html}");
                Ok(1)
            }
            fn delete_signature_template(&self, _: &AccountId, _: i64) -> Result<()> {
                unimplemented!()
            }
        }
        let store = Keeps(Default::default());
        let a = AccountId("a".into());
        let huge = "x".repeat(MAX_INPUT + 1);
        assert!(save_template(&store, &a, "n", &huge).is_err());
        let hostile = r#"<b onclick="x()">{{Name}}</b><script>x()</script><img src="https://t.example/p.png"> Tel. {{Phone}}"#;
        save_template(&store, &a, " My\u{202e}design ", hostile).unwrap();
        let kept = store.0.borrow().clone();
        assert!(kept.starts_with("Mydesign|"), "{kept}");
        assert!(
            kept.contains("{{Name}}") && kept.contains("{{Phone}}"),
            "{kept}"
        );
        for bad in ["onclick", "script", "<img", "t.example"] {
            assert!(!kept.contains(bad), "{bad}: {kept}");
        }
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
            fn signature_image(&self, _: &AccountId, _: i64) -> Result<Option<SignatureImage>> {
                unimplemented!()
            }
            fn set_signature_image(
                &self,
                _: &AccountId,
                _: i64,
                _: Option<&SignatureImage>,
            ) -> Result<()> {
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
