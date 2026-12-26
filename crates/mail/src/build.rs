//! Construcción de mensajes salientes (RFC 5322 y MIME), común a todos los proveedores.

use lettre::address::Envelope;
use lettre::message::header::{ContentTransferEncoding, ContentType};
use lettre::message::{Attachment, Body, Mailbox, MultiPart, SinglePart};
use lettre::{Address as LettreAddress, Message};
use nido_domain::error::{Error, Result};
use nido_domain::model::{Address, MESSAGE, OutgoingAttachment, OutgoingMessage};

/// Tope de los adjuntos (Gmail acepta 25 MiB por mensaje); así no se codifica algo que se rechazará.
const MAX_ATTACHMENTS: usize = 25 << 20;

fn invalid(what: &str) -> Error {
    // Sin el valor: podría ser contenido del correo.
    Error::Protocol(format!("invalid {what}"))
}

/// Rechaza CR/LF: lo escribe el remitente y, en una cabecera, inyectaría otras.
fn clean<'a>(value: &'a str, what: &str) -> Result<&'a str> {
    if value.contains(['\r', '\n']) {
        return Err(invalid(what));
    }
    Ok(value)
}

fn mailbox(a: &Address) -> Result<Mailbox> {
    let email: LettreAddress = clean(&a.email, "address")?
        .parse()
        .map_err(|_| invalid("address"))?;
    let name = a.name.as_deref().map(|n| clean(n, "name")).transpose()?;
    Ok(Mailbox::new(name.map(Into::into), email))
}

/// Un `Message-ID` va entre `<>` y sin espacios; lettre no lo comprueba.
fn message_id(id: &str) -> Result<String> {
    let id = clean(id, "message id")?.trim();
    if id.is_empty() || id.contains(char::is_whitespace) {
        return Err(invalid("message id"));
    }
    Ok(if id.starts_with('<') {
        id.into()
    } else {
        format!("<{id}>")
    })
}

/// A picture shown by the HTML through `cid:`. Only the three kinds a signature can have, and a
/// name that is one word: it is written in a header.
fn inline_picture(a: &OutgoingAttachment) -> Result<SinglePart> {
    let id = a.content_id.as_deref().unwrap_or_default();
    let kind = a.content_type.to_ascii_lowercase();
    if id.is_empty()
        || id.contains(|c: char| c.is_whitespace() || c.is_control() || "<>\"()".contains(c))
        || !matches!(kind.as_str(), "image/png" | "image/jpeg" | "image/gif")
    {
        return Err(invalid("inline picture"));
    }
    let kind = ContentType::parse(&kind).map_err(|_| invalid("inline picture"))?;
    Ok(Attachment::new_inline(id.into()).body(a.data.clone(), kind))
}

/// How a part can travel as it is, if it can: whole lines of up to 998 bytes and no NUL (RFC 2045
/// §2.7 and §2.8). lettre asks for shorter lines.
fn unencoded(data: &[u8]) -> Option<ContentTransferEncoding> {
    let fits = data
        .split(|&b| b == b'\n')
        .all(|line| line.strip_suffix(b"\r").unwrap_or(line).len() <= 998)
        && !data.contains(&0)
        && data.iter().enumerate().all(|(i, &b)| match b {
            b'\r' => data.get(i + 1) == Some(&b'\n'),
            b'\n' => i > 0 && data[i - 1] == b'\r',
            _ => true,
        });
    fits.then_some(if data.is_ascii() {
        ContentTransferEncoding::SevenBit
    } else {
        ContentTransferEncoding::EightBit
    })
}

/// Serializa el mensaje listo para entregar al proveedor. `Bcc` queda en las cabeceras: el
/// proveedor lo usa para repartir y lo quita (Gmail API lo hace). Un proveedor que no lo quite
/// (SMTP) debe sacarlo antes de enviar, o todos los destinatarios verían los `Bcc`.
pub fn build_message(m: &OutgoingMessage) -> Result<Vec<u8>> {
    if m.to.is_empty() && m.cc.is_empty() && m.bcc.is_empty() {
        return Err(Error::Protocol("the message has no recipients".into()));
    }
    build_draft(m)
}

/// Like `build_message`, for a message that is not finished: it may have no recipients.
pub fn build_draft(m: &OutgoingMessage) -> Result<Vec<u8>> {
    let from = mailbox(&m.from)?;
    // Not part of the text; given here because lettre refuses to work it out without recipients.
    let envelope = Envelope::new(Some(from.email.clone()), vec![from.email.clone()])
        .map_err(|_| invalid("address"))?;
    let mut b = Message::builder()
        .envelope(envelope)
        .keep_bcc()
        .from(from)
        .subject(clean(&m.subject, "subject")?);
    for a in &m.to {
        b = b.to(mailbox(a)?);
    }
    for a in &m.cc {
        b = b.cc(mailbox(a)?);
    }
    for a in &m.bcc {
        b = b.bcc(mailbox(a)?);
    }
    for a in &m.reply_to {
        b = b.reply_to(mailbox(a)?);
    }
    if let Some(id) = &m.in_reply_to {
        b = b.in_reply_to(message_id(id)?);
    }
    if !m.references.is_empty() {
        let ids = m
            .references
            .iter()
            .map(|r| message_id(r))
            .collect::<Result<Vec<_>>>()?;
        b = b.references(ids.join(" "));
    }

    let text = m.body.text.clone().unwrap_or_default();
    // What the HTML shows with `cid:` travels with it; the rest are files.
    let (inline, files): (Vec<_>, Vec<_>) =
        m.attachments.iter().partition(|a| a.content_id.is_some());
    let body = match &m.body.html {
        Some(html) if inline.is_empty() => MultiPart::alternative_plain_html(text, html.clone()),
        Some(html) => {
            let mut related = MultiPart::related().singlepart(SinglePart::html(html.clone()));
            for a in inline {
                related = related.singlepart(inline_picture(a)?);
            }
            MultiPart::alternative()
                .singlepart(SinglePart::plain(text))
                .multipart(related)
        }
        None if !inline.is_empty() => return Err(invalid("inline picture")),
        None => MultiPart::mixed().singlepart(SinglePart::plain(text)),
    };
    let size: usize = m.attachments.iter().map(|a| a.data.len()).sum();
    if size > MAX_ATTACHMENTS {
        return Err(Error::Protocol("attachments too large".into()));
    }
    let message = if files.is_empty() {
        b.multipart(body)
    } else {
        let mut parts = MultiPart::mixed().multipart(body);
        for a in files {
            let kind = clean(&a.content_type, "attachment type")?;
            let file = Attachment::new(clean(&a.filename, "attachment name")?.into());
            let lower = kind.to_ascii_lowercase();
            if lower == MESSAGE {
                // Not to be encoded (RFC 2046 §5.2.1): if it cannot go as it is, it goes as a file.
                let data = a.data.clone();
                let (body, kind) = match unencoded(&data) {
                    Some(encoding) => (Body::dangerous_pre_encoded(data, encoding), MESSAGE),
                    None => (Body::new(data), "application/octet-stream"),
                };
                let kind = ContentType::parse(kind).map_err(|_| invalid("attachment type"))?;
                parts = parts.singlepart(file.body(body, kind));
                continue;
            }
            // Un adjunto no puede ser otro contenedor MIME: vendría de un mensaje ajeno.
            if lower.starts_with("multipart/") || lower.starts_with("message/") {
                return Err(invalid("attachment type"));
            }
            let kind = ContentType::parse(kind).map_err(|_| invalid("attachment type"))?;
            parts = parts.singlepart(file.body(a.data.clone(), kind));
        }
        b.multipart(parts)
    };
    Ok(message
        .map_err(|_| Error::Protocol("cannot build the message".into()))?
        .formatted())
}

#[cfg(test)]
mod tests {
    use super::*;
    use nido_domain::model::MessageBody;

    fn addr(email: &str) -> Address {
        Address {
            name: None,
            email: email.into(),
        }
    }

    fn basic() -> OutgoingMessage {
        OutgoingMessage {
            from: addr("yo@example.com"),
            to: vec![addr("ana@example.com")],
            cc: vec![],
            bcc: vec![addr("oculto@example.com")],
            reply_to: vec![addr("ventas@example.com")],
            subject: "Hola".into(),
            body: MessageBody {
                text: Some("texto".into()),
                html: None,
            },
            in_reply_to: Some("abc@example.com".into()),
            references: vec!["<a@x>".into(), "b@x".into()],
            thread_id: None,
            attachments: vec![OutgoingAttachment {
                filename: "nota.txt".into(),
                content_type: "text/plain".into(),
                data: b"contenido".to_vec(),
                content_id: None,
            }],
        }
    }

    #[test]
    fn el_mensaje_construido_se_lee_de_vuelta() {
        let raw = build_message(&basic()).unwrap();
        let parsed = crate::mime::parse_message(&raw).unwrap();
        assert_eq!(parsed.headers.subject.as_deref(), Some("Hola"));
        assert_eq!(parsed.headers.references, ["a@x", "b@x"]);
        assert_eq!(parsed.body.text.as_deref(), Some("texto"));
        assert_eq!(parsed.attachments[0].filename.as_deref(), Some("nota.txt"));
        assert_eq!(parsed.attachments[0].data, b"contenido");
        let text = String::from_utf8(raw).unwrap();
        assert!(text.contains("In-Reply-To: <abc@example.com>"));
        assert!(text.contains("oculto@example.com"));
        assert!(text.contains("Reply-To: ventas@example.com"));
        assert_eq!(parsed.headers.reply_to[0].email, "ventas@example.com");
    }

    #[test]
    fn a_picture_the_html_shows_travels_inside_the_message_and_not_as_a_file() {
        let mut m = basic();
        m.attachments[0].content_id = None;
        m.body.html = Some(r#"<div>Hola</div><img src="cid:logo1@nido" alt="">"#.into());
        m.attachments.push(OutgoingAttachment {
            filename: "signature.png".into(),
            content_type: "image/png".into(),
            data: b"png-bytes".to_vec(),
            content_id: Some("logo1@nido".into()),
        });
        let raw = build_message(&m).unwrap();
        let text = String::from_utf8_lossy(&raw).into_owned();
        assert!(text.contains("multipart/related"), "{text}");
        assert!(text.contains("Content-ID: <logo1@nido>"), "{text}");
        assert!(text.contains("Content-Disposition: inline"), "{text}");
        // The file is still a file, and the picture is not offered as one.
        let parsed = crate::mime::parse_message(&raw).unwrap();
        assert_eq!(parsed.body.text.as_deref(), Some("texto"));
        assert!(parsed.body.html.unwrap().contains("cid:logo1@nido"));
        assert!(
            parsed
                .attachments
                .iter()
                .any(|a| a.filename.as_deref() == Some("nota.txt"))
        );
    }

    #[test]
    fn an_inline_picture_is_refused_if_it_cannot_be_shown_or_is_not_a_picture() {
        let inline = |kind: &str, id: &str| OutgoingAttachment {
            filename: "p".into(),
            content_type: kind.into(),
            data: b"x".to_vec(),
            content_id: Some(id.into()),
        };
        for (kind, id, html) in [
            ("image/png", "ok@nido", None),
            ("image/svg+xml", "ok@nido", Some("<b>x</b>")),
            ("text/html", "ok@nido", Some("<b>x</b>")),
            ("image/png", "a b", Some("<b>x</b>")),
            ("image/png", "a>\r\nBcc: x@evil.com", Some("<b>x</b>")),
            ("image/png", "", Some("<b>x</b>")),
        ] {
            let mut m = basic();
            m.body.html = html.map(Into::into);
            m.attachments = vec![inline(kind, id)];
            assert!(build_message(&m).is_err(), "{kind} {id:?}");
        }
    }

    #[test]
    fn the_sender_name_is_encoded_and_read_back() {
        for name in ["Luis Pérez", "Pérez, Ana <x@evil.com>", "a \"b\" 🐦"] {
            let mut m = basic();
            m.from.name = Some(name.into());
            let raw = build_message(&m).unwrap();
            let from = crate::mime::parse_message(&raw).unwrap().headers.from;
            let from = from.unwrap();
            assert_eq!(from.name.as_deref(), Some(name));
            assert_eq!(from.email, "yo@example.com");
        }
    }

    #[test]
    fn rechaza_saltos_de_linea_en_todo_lo_que_escribe_el_remitente() {
        let evil = "x\r\nBcc: robo@example.com";
        let cases: [fn(&mut OutgoingMessage, &str); 7] = [
            |m, e| m.subject = e.into(),
            |m, e| m.from.name = Some(e.into()),
            |m, e| m.to[0].email = format!("{e}@example.com"),
            |m, e| m.in_reply_to = Some(e.into()),
            |m, e| m.references = vec![e.into()],
            |m, e| m.attachments[0].filename = e.into(),
            |m, e| m.attachments[0].content_type = e.into(),
        ];
        for case in cases {
            let mut m = basic();
            case(&mut m, evil);
            assert!(build_message(&m).is_err());
        }
    }

    #[test]
    fn el_nombre_de_adjunto_con_comillas_y_punto_y_coma_no_rompe_la_cabecera() {
        let mut m = basic();
        m.attachments[0].filename = "a\"; name=\"b;ñ.txt".into();
        let raw = build_message(&m).unwrap();
        let parsed = crate::mime::parse_message(&raw).unwrap();
        assert_eq!(parsed.attachments.len(), 1);
        let name = parsed.attachments[0].filename.as_deref().unwrap();
        assert!(name.contains("ñ.txt"), "{name}");
    }

    #[test]
    fn rechaza_adjuntos_que_son_contenedores_mime() {
        for kind in ["multipart/mixed", "Message/partial"] {
            let mut m = basic();
            m.attachments[0].content_type = kind.into();
            assert!(build_message(&m).is_err());
        }
    }

    #[test]
    fn a_whole_message_is_attached_as_it_is() {
        let mut m = basic();
        let original = "From: Ana <ana@example.com>\r\nSubject: Año\r\n\r\nhola\r\n";
        let original = &format!("{original}{}\r\n", "y".repeat(998));
        let mut sent = |data: String| {
            m.attachments[0].filename = "Año.eml".into();
            m.attachments[0].content_type = "message/rfc822".into();
            m.attachments[0].data = data.into_bytes();
            build_message(&m).unwrap()
        };
        let raw = sent(original.clone());
        let text = String::from_utf8(raw.clone()).unwrap();
        assert!(text.contains(original) && text.contains("Content-Type: message/rfc822"));
        let parsed = crate::mime::parse_message(&raw).unwrap();
        assert_eq!(parsed.attachments.len(), 1);
        let file = &parsed.attachments[0];
        assert_eq!(file.filename.as_deref(), Some("Año.eml"));
        assert_eq!(file.content_type, "message/rfc822");
        assert_eq!(String::from_utf8_lossy(&file.data).trim(), original.trim());

        // What cannot travel unencoded.
        for end in ["x".repeat(999), "a\nb".into(), "a\rb".into(), "\0".into()] {
            let whole = format!("{original}{end}");
            let parsed = crate::mime::parse_message(&sent(whole.clone())).unwrap();
            let file = &parsed.attachments[0];
            assert_eq!(file.content_type, "application/octet-stream");
            assert_eq!(file.data, whole.as_bytes());
        }
    }

    #[test]
    fn exige_destinatarios() {
        let mut m = basic();
        (m.to, m.bcc) = (vec![], vec![]);
        assert!(build_message(&m).is_err());
    }

    #[test]
    fn a_draft_needs_no_recipients_and_keeps_the_hidden_ones() {
        let mut m = basic();
        let read = |m: &OutgoingMessage| {
            let raw = build_draft(m).unwrap();
            crate::mime::parse_message(&raw).unwrap()
        };
        let draft = read(&m);
        assert_eq!(draft.headers.bcc, [addr("oculto@example.com")]);
        assert!(!draft.formatted);
        (m.to, m.bcc) = (vec![], vec![]);
        let draft = read(&m);
        assert!(draft.headers.to.is_empty() && draft.headers.bcc.is_empty());
        m.body.html = Some("<b>texto</b>".into());
        assert!(read(&m).formatted);
        m.subject = "x\r\nBcc: robo@example.com".into();
        assert!(build_draft(&m).is_err());
    }
}
