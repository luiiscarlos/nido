//! Tipos del dominio. No dependen de ningún protocolo ni proveedor.

use std::fmt;

/// Segundos desde la época Unix (UTC).
pub type Timestamp = i64;

/// Identificador estable de una cuenta dentro de nido.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct AccountId(pub String);

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Account {
    pub id: AccountId,
    pub email: String,
    /// Nombre del proveedor (por ejemplo `"gmail"`). Solo informativo para el dominio.
    pub provider: String,
}

/// Dato sensible (token, contraseña). No implementa `Display` y `Debug` lo oculta,
/// para que no acabe en logs ni en mensajes de error.
#[derive(Clone, PartialEq, Eq)]
pub struct Secret(String);

impl Secret {
    pub fn new(value: impl Into<String>) -> Self {
        Self(value.into())
    }

    /// Acceso explícito al valor; úsalo solo en el punto donde se envía al servidor.
    pub fn expose(&self) -> &str {
        &self.0
    }
}

impl fmt::Debug for Secret {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Secret([redacted])")
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MailboxRole {
    Inbox,
    Sent,
    Drafts,
    Trash,
    Junk,
    Archive,
    /// Vista con todos los mensajes (por ejemplo «Todos» en Gmail).
    All,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Mailbox {
    pub name: String,
    pub role: Option<MailboxRole>,
}

/// Estado de un buzón en el servidor. Si cambia `uid_validity`, los UID guardados dejan de valer.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MailboxStatus {
    pub uid_validity: u32,
    pub uid_next: u32,
}

/// Identidad de un mensaje en un buzón concreto.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct MessageKey {
    pub account: AccountId,
    pub mailbox: String,
    pub uid_validity: u32,
    pub uid: u32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Address {
    pub name: Option<String>,
    pub email: String,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Flags {
    pub seen: bool,
    pub answered: bool,
    pub flagged: bool,
    pub draft: bool,
    pub deleted: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MessageHeader {
    pub key: MessageKey,
    /// Identificador del proveedor para deduplicar el mismo mensaje entre buzones
    /// (en Gmail, `X-GM-MSGID`). `None` si el proveedor no lo da.
    pub provider_msg_id: Option<String>,
    pub subject: Option<String>,
    pub from: Option<Address>,
    pub to: Vec<Address>,
    pub date: Option<Timestamp>,
    pub flags: Flags,
    /// Etiquetas del proveedor (Gmail); vacío si no aplica.
    pub labels: Vec<String>,
}

/// Cuerpo tal y como llega: sin sanear. Quien lo muestre debe tratarlo como no fiable.
/// `Debug` solo muestra tamaños, para que el contenido no acabe en logs.
#[derive(Clone, Default, PartialEq, Eq)]
pub struct MessageBody {
    pub text: Option<String>,
    pub html: Option<String>,
}

impl fmt::Debug for MessageBody {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("MessageBody")
            .field("text_len", &self.text.as_ref().map(String::len))
            .field("html_len", &self.html.as_ref().map(String::len))
            .finish()
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Message {
    pub header: MessageHeader,
    pub body: MessageBody,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OutgoingMessage {
    pub from: Address,
    pub to: Vec<Address>,
    pub subject: String,
    pub body: MessageBody,
    /// `Message-ID` del mensaje al que se responde.
    pub in_reply_to: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn secret_no_se_muestra_en_debug() {
        let s = Secret::new("ya29.token-real");
        assert!(!format!("{s:?}").contains("token-real"));
        assert_eq!(s.expose(), "ya29.token-real");
    }

    #[test]
    fn secret_dentro_de_otra_estructura_tampoco_se_muestra() {
        assert!(!format!("{:?}", Some(Secret::new("clave"))).contains("clave"));
    }

    #[test]
    fn el_cuerpo_no_se_muestra_en_debug() {
        let body = MessageBody {
            text: Some("contenido privado".into()),
            html: Some("<p>otro secreto</p>".into()),
        };
        let out = format!("{body:?}");
        assert!(!out.contains("privado") && !out.contains("secreto"));
        assert!(out.contains("17"));
    }
}
