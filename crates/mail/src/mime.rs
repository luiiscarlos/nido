//! Lectura del formato de correo (RFC 5322 y MIME), común a todos los proveedores.

use mail_parser::MessageParser;
use nido_domain::model::{Address, Attachment, MessageBody, Timestamp};

/// Cabeceras de un mensaje ya interpretadas. Son contenido no fiable: las escribe el remitente.
#[derive(Default)]
pub struct Headers {
    pub subject: Option<String>,
    pub from: Option<Address>,
    pub reply_to: Vec<Address>,
    pub to: Vec<Address>,
    pub cc: Vec<Address>,
    /// Only in the person's own drafts and sent messages.
    pub bcc: Vec<Address>,
    pub message_id: Option<String>,
    pub references: Vec<String>,
}

/// Interpreta cabeceras que el proveedor entrega ya separadas en nombre y valor.
pub fn parse_headers<'a>(fields: impl IntoIterator<Item = (&'a str, &'a str)>) -> Headers {
    let mut raw = String::new();
    for (name, value) in fields {
        // Sin saltos de línea, un valor no puede hacerse pasar por otra cabecera.
        let value = value.replace(['\r', '\n'], " ");
        raw.push_str(&format!("{name}: {value}\r\n"));
    }
    raw.push_str("\r\n");
    match MessageParser::default().parse_headers(&raw) {
        Some(message) => headers_of(&message),
        None => Headers::default(),
    }
}

/// Mensaje completo interpretado. Todo es contenido no fiable.
pub struct Parsed {
    pub headers: Headers,
    /// `Date` header: whatever the sender says.
    pub date: Option<Timestamp>,
    pub body: MessageBody,
    /// It came with HTML of its own (`body.html` is also made up from a plain text).
    pub formatted: bool,
    pub attachments: Vec<Attachment>,
}

/// Interpreta un mensaje completo (RFC 5322 con MIME). `None` si no se puede leer.
pub fn parse_message(raw: &[u8]) -> Option<Parsed> {
    let message = MessageParser::default().parse(raw)?;
    Some(Parsed {
        headers: headers_of(&message),
        date: message.date().map(|d| d.to_timestamp()),
        formatted: message.html_body().any(|part| {
            part.content_type()
                .and_then(|t| t.subtype().map(|s| s.eq_ignore_ascii_case("html")))
                .unwrap_or(false)
        }),
        body: MessageBody {
            text: message.body_text(0).map(Into::into),
            html: message.body_html(0).map(Into::into),
        },
        attachments: message
            .attachments()
            .map(|part| Attachment {
                filename: part.attachment_name().and_then(safe_filename),
                content_type: part.content_type().map_or_else(
                    || "application/octet-stream".into(),
                    |t| format!("{}/{}", t.ctype(), t.subtype().unwrap_or("octet-stream")),
                ),
                data: part.decoded().into_owned(),
            })
            .collect(),
    })
}

/// The message without the headers that tell its hidden recipients.
pub fn without_bcc(raw: &[u8]) -> Vec<u8> {
    let mut kept = Vec::with_capacity(raw.len());
    let (mut in_headers, mut hidden) = (true, false);
    for line in raw.split_inclusive(|&b| b == b'\n') {
        in_headers &= !matches!(line, b"\n" | b"\r\n");
        // A line that starts with a space goes on with the header before.
        if in_headers && !line.starts_with(b" ") && !line.starts_with(b"\t") {
            let name = line.split(|&b| b == b':').next().unwrap_or_default();
            let name = name.trim_ascii();
            hidden = name.eq_ignore_ascii_case(b"bcc") || name.eq_ignore_ascii_case(b"resent-bcc");
        }
        if !(in_headers && hidden) {
            kept.extend_from_slice(line);
        }
    }
    kept
}

/// Text of a part whose transfer encoding is already undone, in the charset its `Content-Type` says.
pub fn decode_text(content_type: &str, data: Vec<u8>) -> String {
    let data = match String::from_utf8(data) {
        Ok(text) => return text,
        Err(e) => e.into_bytes(),
    };
    let header = content_type.replace(['\r', '\n'], " ");
    let mut raw =
        format!("Content-Type: {header}\r\nContent-Transfer-Encoding: binary\r\n\r\n").into_bytes();
    raw.extend_from_slice(&data);
    MessageParser::default()
        .parse(&raw)
        .and_then(|m| m.body_text(0).map(Into::into))
        .unwrap_or_else(|| String::from_utf8_lossy(&data).into_owned())
}

/// Nombre de adjunto apto para mostrar y para usar como archivo: sin controles, sin caracteres
/// de dirección o ancho cero, sin separadores de ruta ni caracteres vedados en Windows, sin
/// nombres reservados y de longitud acotada. `None` si no queda nada.
pub fn safe_filename(name: &str) -> Option<String> {
    let clean: String = name
        .chars()
        .filter(|&c| {
            !c.is_control()
                && !matches!(c, '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}' | '\u{feff}')
        })
        .map(|c| if "/\\:*?\"<>|".contains(c) { '_' } else { c })
        .take(100)
        .collect();
    let clean = clean.trim_matches(|c| c == '.' || c == ' ');
    if clean.is_empty() {
        return None;
    }
    let stem = clean
        .split('.')
        .next()
        .unwrap_or_default()
        .to_ascii_uppercase();
    let reserved = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || ["COM", "LPT"].iter().any(|p| {
            stem.strip_prefix(p)
                .is_some_and(|n| matches!(n.as_bytes(), [b'1'..=b'9']))
        });
    Some(if reserved {
        format!("_{clean}")
    } else {
        clean.into()
    })
}

fn headers_of(message: &mail_parser::Message<'_>) -> Headers {
    Headers {
        subject: message.subject().map(Into::into),
        from: addresses(message.from()).into_iter().next(),
        reply_to: addresses(message.reply_to()),
        to: addresses(message.to()),
        cc: addresses(message.cc()),
        bcc: addresses(message.bcc()),
        message_id: message.message_id().map(Into::into),
        references: message
            .references()
            .map(|l| l.iter().map(Into::into).collect())
            .unwrap_or_default(),
    }
}

fn addresses(list: Option<mail_parser::AddressList<'_>>) -> Vec<Address> {
    list.into_iter()
        .flat_map(|l| l.mailboxes())
        .filter_map(|m| {
            Some(Address {
                name: m.name().map(Into::into),
                email: m.address()?.into(),
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_hidden_recipients_are_taken_out_of_the_headers_only() {
        let raw = b"To: a@x\r\nBcc: b@x,\r\n c@x,\r\n\td@x\r\nResent-BCC : e@x\r\nSubject: s\r\n t\r\n\r\nBcc: text\r\n";
        assert_eq!(
            without_bcc(raw),
            b"To: a@x\r\nSubject: s\r\n t\r\n\r\nBcc: text\r\n"
        );
        assert_eq!(without_bcc(b"Bcc: b@x\n\nhi"), b"\nhi");
        assert_eq!(without_bcc(b"To: a@x\nBcc: b@x"), b"To: a@x\n");
        // A header may go on with a line of spaces: the headers do not end there.
        assert_eq!(
            without_bcc(b"To: a@x\n\t\nBcc: b@x\n\nhi"),
            b"To: a@x\n\t\n\nhi"
        );
        assert_eq!(without_bcc(b""), b"");
    }

    #[test]
    fn interpreta_direcciones_asunto_e_hilo() {
        let h = parse_headers([
            ("From", "\"Pérez, Ana\" <ana@example.com>"),
            ("Reply-To", "Ventas <ventas@example.com>, e@example.com"),
            (
                "To",
                "b@example.com, Equipo: c@example.com, D <d@example.com>;",
            ),
            ("Subject", "=?UTF-8?Q?Reuni=C3=B3n?= del martes"),
            ("Message-ID", "<3@example.com>"),
            ("References", "<1@example.com> <2@example.com>"),
        ]);
        let from = h.from.unwrap();
        assert_eq!(from.name.as_deref(), Some("Pérez, Ana"));
        assert_eq!(from.email, "ana@example.com");
        let reply_to: Vec<_> = h.reply_to.iter().map(|a| a.email.as_str()).collect();
        assert_eq!(reply_to, ["ventas@example.com", "e@example.com"]);
        let to: Vec<_> = h.to.iter().map(|a| a.email.as_str()).collect();
        assert_eq!(to, ["b@example.com", "c@example.com", "d@example.com"]);
        assert_eq!(h.subject.as_deref(), Some("Reunión del martes"));
        assert_eq!(h.message_id.as_deref(), Some("3@example.com"));
        assert_eq!(h.references, ["1@example.com", "2@example.com"]);
        assert!(h.cc.is_empty());
    }

    #[test]
    fn un_valor_no_puede_inyectar_otra_cabecera() {
        let h = parse_headers([("Subject", "hola\r\nFrom: falso@example.com")]);
        assert!(h.from.is_none());
    }

    #[test]
    fn lee_cuerpo_y_adjuntos() {
        let raw = "From: a@example.com\r\nSubject: Hola\r\nMIME-Version: 1.0\r\n\
            Content-Type: multipart/mixed; boundary=B\r\n\r\n\
            --B\r\nContent-Type: multipart/alternative; boundary=A\r\n\r\n\
            --A\r\nContent-Type: text/plain; charset=utf-8\r\n\r\ntexto\r\n\
            --A\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<b>html</b>\r\n--A--\r\n\
            --B\r\nContent-Type: application/pdf\r\n\
            Content-Disposition: attachment; filename=\"a\x07b\u{202e}.pdf\"\r\n\
            Content-Transfer-Encoding: base64\r\n\r\nAAAA\r\n--B--\r\n";
        let m = parse_message(raw.as_bytes()).unwrap();
        assert_eq!(m.headers.subject.as_deref(), Some("Hola"));
        assert_eq!(m.body.text.as_deref().map(str::trim), Some("texto"));
        assert_eq!(m.body.html.as_deref().map(str::trim), Some("<b>html</b>"));
        let [a] = &m.attachments[..] else {
            panic!("{:?}", m.attachments)
        };
        assert_eq!(a.filename.as_deref(), Some("ab.pdf"));
        assert_eq!(a.content_type, "application/pdf");
        assert!(!a.data.is_empty());
    }

    #[test]
    fn el_nombre_de_adjunto_es_seguro() {
        for (entrada, esperado) in [
            ("../../etc/passwd", Some("_.._etc_passwd")),
            ("..", None),
            ("a\\b:c.txt", Some("a_b_c.txt")),
            ("con.txt", Some("_con.txt")),
            ("COM1", Some("_COM1")),
            ("com10.txt", Some("com10.txt")),
            ("informe.pdf. ", Some("informe.pdf")),
        ] {
            assert_eq!(safe_filename(entrada).as_deref(), esperado, "{entrada}");
        }
        assert_eq!(safe_filename(&"a".repeat(500)).unwrap().len(), 100);
    }

    #[test]
    fn text_is_decoded_with_the_declared_charset() {
        assert_eq!(decode_text("text/plain", "año".into()), "año");
        assert_eq!(
            decode_text("text/plain; charset=iso-8859-1", b"a\xf1o".to_vec()),
            "año"
        );
    }

    #[test]
    fn sin_cabeceras_no_falla() {
        assert!(parse_headers([]).subject.is_none());
    }
}
