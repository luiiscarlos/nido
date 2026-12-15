//! Lectura del formato de correo (RFC 5322 y MIME), común a todos los proveedores.

use mail_parser::MessageParser;
use nido_domain::model::Address;

/// Cabeceras de un mensaje ya interpretadas. Son contenido no fiable: las escribe el remitente.
#[derive(Default)]
pub struct Headers {
    pub subject: Option<String>,
    pub from: Option<Address>,
    pub to: Vec<Address>,
    pub cc: Vec<Address>,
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
    let Some(message) = MessageParser::default().parse_headers(&raw) else {
        return Headers::default();
    };
    Headers {
        subject: message.subject().map(Into::into),
        from: addresses(message.from()).into_iter().next(),
        to: addresses(message.to()),
        cc: addresses(message.cc()),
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
    fn interpreta_direcciones_asunto_e_hilo() {
        let h = parse_headers([
            ("From", "\"Pérez, Ana\" <ana@example.com>"),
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
    fn sin_cabeceras_no_falla() {
        assert!(parse_headers([]).subject.is_none());
    }
}
