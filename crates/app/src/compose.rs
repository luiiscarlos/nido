//! Responder y reenviar: arma el mensaje saliente a partir de uno recibido.

use crate::format;
use nido_domain::error::{Error, Result};
use nido_domain::model::{
    Address, Language, MESSAGE, Message, MessageBody, MessageHeader, OutgoingAttachment,
    OutgoingMessage,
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

/// What was written (`text` and, with its formatting, `html`), `intro` and the original.
fn quoting(original: &Message, text: &str, html: Option<&str>, intro: &str) -> MessageBody {
    let body = &original.body;
    let rich = body.html.as_deref().map(format::quotable);
    let plain = match (&body.text, &rich) {
        (Some(text), _) if !text.trim().is_empty() => text.clone(),
        (_, Some(rich)) => format::plain(rich),
        _ => String::new(),
    };
    let quoted: String = plain.lines().map(|l| format!("> {l}\n")).collect();
    let rich = rich
        .filter(|rich| !rich.is_empty())
        .unwrap_or_else(|| format::lines(&plain));
    MessageBody {
        text: Some(format!("{text}\n\n{intro}\n{quoted}")),
        html: format::to_send_quoting(html, text, intro, &rich),
    }
}

fn outgoing(
    from: Address,
    to: Vec<Address>,
    subject: String,
    body: MessageBody,
) -> OutgoingMessage {
    OutgoingMessage {
        from,
        to,
        cc: vec![],
        bcc: vec![],
        reply_to: vec![],
        subject,
        body,
        in_reply_to: None,
        references: vec![],
        thread_id: None,
        attachments: vec![],
    }
}

/// Respuesta a quien toca (`reply_to`), dentro del hilo y citando el original. `html`: lo escrito
/// con su formato, si lo tiene.
pub fn reply(
    original: &Message,
    from: Address,
    text: &str,
    html: Option<&str>,
    language: Language,
) -> Result<OutgoingMessage> {
    let h = &original.header;
    let sender = h
        .from
        .as_ref()
        .ok_or_else(|| Error::Protocol("the message has no sender".into()))?;
    let to = reply_to(h, &from.email);
    let wrote = match language {
        Language::Spanish => "escribió",
        Language::English => "wrote",
    };
    let mut m = outgoing(
        from,
        to,
        with_prefix("Re:", h.subject.as_deref()),
        quoting(original, text, html, &format!("{} {wrote}:", sender.email)),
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

/// The addresses of `list` once each, without those of `skip`.
fn others<'a>(list: impl IntoIterator<Item = &'a Address>, skip: &[&str]) -> Vec<Address> {
    let mut kept: Vec<Address> = vec![];
    for a in list {
        let same = |email: &str| a.email.eq_ignore_ascii_case(email);
        if !a.email.is_empty()
            && !skip.iter().any(|e| same(e))
            && !kept.iter().any(|k| same(&k.email))
        {
            kept.push(a.clone());
        }
    }
    kept
}

fn sent_from(h: &MessageHeader, own: &str) -> bool {
    h.from
        .as_ref()
        .is_some_and(|a| a.email.eq_ignore_ascii_case(own))
}

/// Who a reply goes to: whoever the sender asks (`Reply-To`) or the sender and, for a message sent
/// from `own`, the people it was sent to. Empty if the message has no sender.
pub fn reply_to(h: &MessageHeader, own: &str) -> Vec<Address> {
    if sent_from(h, own) {
        // Sent only to copies: they are the ones to answer.
        for list in [&h.to, &h.cc] {
            let found = others(list, &[own]);
            if !found.is_empty() {
                return found;
            }
        }
    }
    let asked = others(h.reply_to.iter().flatten(), &[own]);
    if !asked.is_empty() && !sent_from(h, own) {
        return asked;
    }
    // Also a note to oneself.
    others(&h.from, &[])
}

/// `false` if the message may ask to be answered at an address that is not known here.
pub fn knows_reply_to(h: &MessageHeader, own: &str) -> bool {
    h.reply_to.is_some() || sent_from(h, own)
}

/// Who a reply to everyone goes to, as `(to, cc)`: those of a plain reply, and the rest in copy.
/// `None` if there is no one else.
pub fn reply_all(h: &MessageHeader, own: &str) -> Option<(Vec<Address>, Vec<Address>)> {
    let to = reply_to(h, own);
    let mut skip: Vec<&str> = to.iter().map(|a| a.email.as_str()).collect();
    skip.push(own);
    let cc = others(h.to.iter().chain(&h.cc), &skip);
    (!to.is_empty() && !cc.is_empty()).then_some((to, cc))
}

/// `build_message` refuses `multipart/*` and `message/*`, whole messages aside: such a part
/// travels as a plain file.
pub fn sendable(content_type: &str) -> String {
    let lower = content_type.to_ascii_lowercase();
    if lower == MESSAGE {
        lower
    } else if lower.starts_with("message/") || lower.starts_with("multipart/") {
        "application/octet-stream".into()
    } else {
        content_type.into()
    }
}

/// Reenvío con el original citado y sus adjuntos. `html`: lo escrito con su formato, si lo tiene.
pub fn forward(
    original: &Message,
    from: Address,
    to: Address,
    text: &str,
    html: Option<&str>,
    language: Language,
) -> OutgoingMessage {
    let h = &original.header;
    let sender = h.from.as_ref().map_or("", |a| a.email.as_str());
    let (title, by) = match language {
        Language::Spanish => ("Mensaje reenviado", "De"),
        Language::English => ("Forwarded message", "From"),
    };
    let mut m = outgoing(
        from,
        vec![to],
        with_prefix("Fwd:", h.subject.as_deref()),
        quoting(
            original,
            text,
            html,
            &format!("---------- {title} ----------\n{by}: {sender}\n"),
        ),
    );
    m.attachments = original
        .attachments
        .iter()
        .map(|a| OutgoingAttachment {
            filename: a.filename.clone().unwrap_or_else(|| "attachment".into()),
            content_type: sendable(&a.content_type),
            data: a.data.clone(),
            content_id: None,
        })
        .collect();
    m
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_whole_messages_are_sent_as_containers() {
        assert_eq!(sendable("Message/RFC822"), "message/rfc822");
        assert_eq!(sendable("message/partial"), "application/octet-stream");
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
                verified: false,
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
                reply_to: None,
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
        let r = reply(
            &plan,
            addr("yo@example.com"),
            "vale",
            None,
            Language::Spanish,
        )
        .unwrap();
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
        // Sent by me: the copies are the ones a plain reply leaves out.
        assert_eq!(
            all("me@x.com", &["b@x.com"], &["me@x.com", "c@x.com"]),
            pair("b@x.com", "c@x.com")
        );
        assert_eq!(all("me@x.com", &["b@x.com"], &[]), None);
        assert_eq!(all("me@x.com", &[], &["c@x.com"]), None);
        assert_eq!(all("me@x.com", &["me@x.com"], &[]), None);
        let mut nobody = original("x").header;
        nobody.from = None;
        assert_eq!(reply_all(&nobody, "me@x.com"), None);
    }

    #[test]
    fn a_reply_goes_where_the_message_asks() {
        let emails = |l: &[Address]| l.iter().map(|a| a.email.clone()).collect::<Vec<_>>();
        let case = |from: &str, asked: &[&str]| {
            let mut o = original("x");
            o.header.from = Some(addr(from));
            o.header.reply_to = Some(asked.iter().map(|e| addr(e)).collect());
            o.header.to = vec![addr("me@x.com"), addr("b@x.com")];
            let sent = reply(&o, addr("me@x.com"), "", None, Language::English).unwrap();
            let (to, cc) = reply_all(&o.header, "me@x.com").unwrap_or_default();
            assert!(cc.is_empty() || to == sent.to);
            (emails(&sent.to).join(","), emails(&cc).join(","))
        };
        assert_eq!(
            case("no@x.com", &["shop@x.com", "Shop@x.com"]),
            ("shop@x.com".into(), "b@x.com".into())
        );
        // A list: everyone else is already in it.
        assert_eq!(
            case("no@x.com", &["b@x.com"]),
            ("b@x.com".into(), String::new())
        );
        // Nothing asked, only me, the sender too, or my own message.
        for asked in [&[][..], &["me@x.com"], &["NO@x.com"]] {
            let (to, _) = case("no@x.com", asked);
            assert!(to.eq_ignore_ascii_case("no@x.com"), "{asked:?}");
        }
        assert_eq!(
            case("me@x.com", &["shop@x.com"]),
            ("b@x.com".into(), String::new())
        );
        let mut old = original("x").header;
        assert!(!knows_reply_to(&old, "me@x.com") && knows_reply_to(&old, "ana@example.com"));
        old.reply_to = Some(vec![]);
        assert!(knows_reply_to(&old, "me@x.com"));
    }

    #[test]
    fn a_reply_to_my_own_message_goes_to_the_people_it_was_sent_to() {
        let me = || addr("me@x.com");
        let to = |to: Vec<Address>, cc: Vec<Address>| {
            let mut o = original("x");
            o.header.from = Some(addr("Me@x.com"));
            (o.header.to, o.header.cc) = (to, cc);
            let r = reply(&o, me(), "", None, Language::Spanish).unwrap();
            // The quote is still of who wrote it.
            assert!(r.body.text.unwrap().contains("Me@x.com escribió:"));
            let r = reply(&o, me(), "", None, Language::English).unwrap();
            assert!(r.body.text.unwrap().contains("Me@x.com wrote:"));
            let emails: Vec<_> = r.to.into_iter().map(|a| a.email).collect();
            emails.join(",")
        };
        let (b, c) = (|| addr("b@x.com"), || addr("c@x.com"));
        assert_eq!(to(vec![b(), me()], vec![c()]), "b@x.com");
        assert_eq!(to(vec![], vec![c()]), "c@x.com");
        // A note to myself.
        assert_eq!(to(vec![me()], vec![]), "Me@x.com");
    }

    #[test]
    fn the_original_is_quoted_with_its_formatting() {
        let mut o = original("Plan");
        let send = |o: &Message, html| {
            let r = reply(o, addr("me@x.com"), "ok", html, Language::English).unwrap();
            (r.body.text.unwrap(), r.body.html)
        };
        // Only text on both sides.
        assert_eq!(send(&o, None).1, None);
        o.body.html = Some("<p>hola</p><p><b>adiós</b></p>".into());
        let (text, html) = send(&o, None);
        assert_eq!(text, "ok\n\nana@example.com wrote:\n> hola\n> adiós\n");
        let html = html.unwrap();
        assert!(html.contains("<div>ok</div>") && html.contains("<b>adiós</b></p></blockquote>"));
        // With no text of its own, it comes from the HTML.
        o.body.text = None;
        assert_eq!(send(&o, None).0, text);
        // Only an image: there is nothing to quote, and what was written still goes.
        o.body.html = Some("<img src='https://t.example/p.gif'>".into());
        let (text, html) = send(&o, Some("<b>ok</b>"));
        assert_eq!(text, "ok\n\nana@example.com wrote:\n");
        assert!(html.unwrap().contains("<b>ok</b>"));
    }

    #[test]
    fn un_asunto_con_acentos_no_hace_panic() {
        for s in ["éé", "aéé", "é"] {
            let f = forward(
                &original(s),
                addr("a@x.com"),
                addr("b@x.com"),
                "",
                None,
                Language::Spanish,
            );
            assert!(f.subject.starts_with("Fwd:"));
        }
    }

    #[test]
    fn acota_las_references() {
        let mut o = original("x");
        o.header.references = (0..100).map(|i| format!("<{i}@x>")).collect();
        let r = reply(&o, addr("yo@example.com"), "", None, Language::Spanish).unwrap();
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
            None,
            Language::Spanish,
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
        let f = forward(
            &o,
            addr("yo@example.com"),
            addr("b@x.com"),
            "",
            None,
            Language::English,
        );
        assert!(
            f.body
                .text
                .unwrap()
                .contains("Forwarded message ----------\nFrom: ")
        );
        assert_eq!(f.attachments[0].data, b"hola");
        assert_eq!(f.attachments[1].filename, "attachment");
    }
}
