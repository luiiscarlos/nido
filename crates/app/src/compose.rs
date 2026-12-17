//! Responder y reenviar: arma el mensaje saliente a partir de uno recibido.

use nido_domain::error::{Error, Result};
use nido_domain::model::{
    Address, Message, MessageBody, MessageHeader, OutgoingAttachment, OutgoingMessage,
};

const MAX_REFERENCES: usize = 20;

fn with_prefix(prefix: &str, subject: Option<&str>) -> String {
    let subject = subject.unwrap_or_default().trim();
    // Por bytes: un corte de `str` dentro de un carácter multibyte haría panic.
    let has = subject
        .as_bytes()
        .get(..prefix.len())
        .is_some_and(|b| b.eq_ignore_ascii_case(prefix.as_bytes()));
    if has {
        subject.into()
    } else {
        format!("{prefix} {subject}")
    }
}

fn quoted(original: &Message) -> String {
    let text = original.body.text.as_deref().unwrap_or_default();
    text.lines().map(|l| format!("> {l}\n")).collect()
}

fn outgoing(from: Address, to: Vec<Address>, subject: String, text: String) -> OutgoingMessage {
    OutgoingMessage {
        from,
        to,
        cc: vec![],
        bcc: vec![],
        subject,
        body: MessageBody {
            text: Some(text),
            html: None,
        },
        in_reply_to: None,
        references: vec![],
        thread_id: None,
        attachments: vec![],
    }
}

/// Respuesta al remitente, dentro del hilo y citando el texto original.
pub fn reply(original: &Message, from: Address, text: &str) -> Result<OutgoingMessage> {
    let h = &original.header;
    let to = h
        .from
        .clone()
        .ok_or_else(|| Error::Protocol("el mensaje no tiene remitente".into()))?;
    let mut m = outgoing(
        from,
        vec![to.clone()],
        with_prefix("Re:", h.subject.as_deref()),
        format!("{text}\n\n{} escribió:\n{}", to.email, quoted(original)),
    );
    m.in_reply_to = h.message_id.clone();
    m.thread_id = h.thread_id.clone();
    // Las References vienen de un correo ajeno: se conservan solo las últimas (RFC 5322 §3.6.4).
    let refs: Vec<_> = h
        .references
        .iter()
        .cloned()
        .chain(h.message_id.clone())
        .collect();
    m.references = refs[refs.len().saturating_sub(MAX_REFERENCES)..].to_vec();
    Ok(m)
}

/// Who a reply to everyone goes to, as `(to, cc)`: the sender, and the rest in copy. For a message
/// sent from `own`, the people it was sent to. `None` if that adds no one to a plain reply.
pub fn reply_all(h: &MessageHeader, own: &str) -> Option<(Vec<Address>, Vec<Address>)> {
    let from = h.from.as_ref()?;
    let mine = from.email.eq_ignore_ascii_case(own);
    let mut seen = vec![own.to_ascii_lowercase()];
    let mut fresh = |list: &[&Address]| -> Vec<Address> {
        let mut kept = vec![];
        for a in list {
            let email = a.email.to_ascii_lowercase();
            if !email.is_empty() && !seen.contains(&email) {
                seen.push(email);
                kept.push((*a).clone());
            }
        }
        kept
    };
    let (to, cc): (Vec<_>, Vec<_>) = (h.to.iter().collect(), h.cc.iter().collect());
    if mine {
        let (to, cc) = (fresh(&to), fresh(&cc));
        // Sent only to copies: someone has to be in `to`.
        let (to, cc) = if to.is_empty() { (cc, to) } else { (to, cc) };
        return (!to.is_empty()).then_some((to, cc));
    }
    let sender = fresh(&[from]);
    let rest = fresh(&[to, cc].concat());
    (!sender.is_empty() && !rest.is_empty()).then_some((sender, rest))
}

/// `build_message` refuses `message/*` and `multipart/*`: such a part travels as a plain file.
pub fn sendable(content_type: &str) -> String {
    let lower = content_type.to_ascii_lowercase();
    if lower.starts_with("message/") || lower.starts_with("multipart/") {
        "application/octet-stream".into()
    } else {
        content_type.into()
    }
}

/// Reenvío con el texto original citado y los adjuntos originales.
pub fn forward(original: &Message, from: Address, to: Address, text: &str) -> OutgoingMessage {
    let h = &original.header;
    let sender = h.from.as_ref().map_or("", |a| a.email.as_str());
    let mut m = outgoing(
        from,
        vec![to],
        with_prefix("Fwd:", h.subject.as_deref()),
        format!(
            "{text}\n\n---------- Mensaje reenviado ----------\nDe: {sender}\n\n{}",
            quoted(original)
        ),
    );
    m.attachments = original
        .attachments
        .iter()
        .map(|a| OutgoingAttachment {
            filename: a.filename.clone().unwrap_or_else(|| "attachment".into()),
            content_type: sendable(&a.content_type),
            data: a.data.clone(),
        })
        .collect();
    m
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_attached_message_is_forwarded_as_a_plain_file() {
        assert_eq!(sendable("message/rfc822"), "application/octet-stream");
        assert_eq!(sendable("Multipart/mixed"), "application/octet-stream");
        assert_eq!(sendable("application/pdf"), "application/pdf");
    }
    use nido_domain::model::{AccountId, Attachment, Flags, MessageHeader, MessageKey};

    fn addr(email: &str) -> Address {
        Address {
            name: None,
            email: email.into(),
        }
    }

    fn original(subject: &str) -> Message {
        Message {
            header: MessageHeader {
                thread_id: None,
                snippet: None,
                size: None,
                key: MessageKey {
                    account: AccountId("a".into()),
                    id: "1".into(),
                },
                mailboxes: vec![],
                message_id: Some("<m2@x>".into()),
                references: vec!["<m1@x>".into()],
                subject: Some(subject.into()),
                from: Some(addr("ana@example.com")),
                to: vec![],
                cc: vec![],
                date: None,
                flags: Flags::default(),
            },
            body: MessageBody {
                text: Some("hola\nadiós".into()),
                html: None,
            },
            attachments: vec![],
        }
    }

    #[test]
    fn responde_en_el_hilo_sin_repetir_el_prefijo() {
        let mut plan = original("RE: Plan");
        plan.header.thread_id = Some("t1".into());
        let r = reply(&plan, addr("yo@example.com"), "vale").unwrap();
        assert_eq!(r.thread_id.as_deref(), Some("t1"));
        assert_eq!(r.subject, "RE: Plan");
        assert_eq!(r.to, [addr("ana@example.com")]);
        assert_eq!(r.in_reply_to.as_deref(), Some("<m2@x>"));
        assert_eq!(r.references, ["<m1@x>", "<m2@x>"]);
        assert!(r.body.text.unwrap().ends_with("> hola\n> adiós\n"));
    }

    #[test]
    fn a_reply_to_all_reaches_everyone_once_and_never_the_account() {
        let all = |from: &str, to: &[&str], cc: &[&str]| {
            let mut h = original("x").header;
            h.from = Some(addr(from));
            h.to = to.iter().map(|e| addr(e)).collect();
            h.cc = cc.iter().map(|e| addr(e)).collect();
            let emails = |l: Vec<Address>| l.into_iter().map(|a| a.email).collect::<Vec<_>>();
            reply_all(&h, "me@x.com").map(|(to, cc)| (emails(to).join(","), emails(cc).join(",")))
        };
        let pair = |to: &str, cc: &str| Some((to.to_owned(), cc.to_owned()));
        assert_eq!(
            all(
                "ana@x.com",
                &["Me@x.com", "b@x.com"],
                &["B@x.com", "ANA@x.com", "c@x.com"]
            ),
            pair("ana@x.com", "b@x.com,c@x.com")
        );
        // Only the two of us: the same as a plain reply.
        assert_eq!(all("ana@x.com", &["me@x.com"], &[]), None);
        // Sent by me: to the people it went to.
        assert_eq!(
            all("me@x.com", &["b@x.com"], &["me@x.com", "c@x.com"]),
            pair("b@x.com", "c@x.com")
        );
        assert_eq!(all("me@x.com", &[], &["c@x.com"]), pair("c@x.com", ""));
        assert_eq!(all("me@x.com", &["me@x.com"], &[]), None);
        let mut nobody = original("x").header;
        nobody.from = None;
        assert_eq!(reply_all(&nobody, "me@x.com"), None);
    }

    #[test]
    fn un_asunto_con_acentos_no_hace_panic() {
        for s in ["éé", "aéé", "é"] {
            let f = forward(&original(s), addr("a@x.com"), addr("b@x.com"), "");
            assert!(f.subject.starts_with("Fwd:"));
        }
    }

    #[test]
    fn acota_las_references() {
        let mut o = original("x");
        o.header.references = (0..100).map(|i| format!("<{i}@x>")).collect();
        let r = reply(&o, addr("yo@example.com"), "").unwrap();
        assert_eq!(r.references.len(), MAX_REFERENCES);
        assert_eq!(r.references.last().unwrap(), "<m2@x>");
    }

    #[test]
    fn reenvia_a_otro_destinatario() {
        let f = forward(
            &original("Plan"),
            addr("yo@example.com"),
            addr("luis@example.com"),
            "mira",
        );
        assert_eq!(f.subject, "Fwd: Plan");
        assert_eq!(f.to, [addr("luis@example.com")]);
        assert!(f.in_reply_to.is_none());
    }

    #[test]
    fn reenvia_los_adjuntos() {
        let mut o = original("Plan");
        o.attachments = vec![
            Attachment {
                filename: Some("a.txt".into()),
                content_type: "text/plain".into(),
                data: b"hola".to_vec(),
            },
            Attachment {
                filename: None,
                content_type: "application/pdf".into(),
                data: vec![1],
            },
        ];
        let f = forward(&o, addr("yo@example.com"), addr("b@x.com"), "");
        assert_eq!(f.attachments[0].data, b"hola");
        assert_eq!(f.attachments[1].filename, "attachment");
    }
}
