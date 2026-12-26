//! Tipos del dominio. No dependen de ningún protocolo ni proveedor.
//!
//! Los tipos con datos personales implementan `Debug` a mano para que no acaben en logs.

use std::fmt;

/// Segundos desde la época Unix (UTC).
pub type Timestamp = i64;

/// Identificador estable de una cuenta dentro de nido.
#[derive(Clone, PartialEq, Eq, Hash)]
pub struct AccountId(pub String);

/// Oculta el valor: contiene el correo de la cuenta.
impl fmt::Debug for AccountId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("AccountId([redacted])")
    }
}

#[derive(Clone, PartialEq, Eq)]
pub struct Account {
    pub id: AccountId,
    pub email: String,
    /// Nombre del proveedor (por ejemplo `"gmail"`). Solo informativo para el dominio.
    pub provider: String,
}

impl fmt::Debug for Account {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Account")
            .field("id", &self.id)
            .field("provider", &self.provider)
            .finish_non_exhaustive()
    }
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

/// What nido writes on its own in a message or a page.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Language {
    Spanish,
    English,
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
    /// Identificador opaco del proveedor (etiqueta en Gmail, carpeta en Outlook).
    pub id: String,
    pub name: String,
    pub role: Option<MailboxRole>,
    /// The one the person gave it, as `#rrggbb`.
    pub color: Option<String>,
}

/// Identidad de un mensaje. `id` es opaco: solo el adaptador del proveedor sabe interpretarlo.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct MessageKey {
    pub account: AccountId,
    pub id: String,
}

/// Punto de la sincronización, opaco y propio de cada proveedor. Se guarda y se devuelve tal cual.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SyncCursor(pub String);

/// Una página de cambios del servidor.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SyncPage {
    /// Mensajes nuevos o modificados, con su estado actual completo.
    pub changed: Vec<MessageHeader>,
    pub removed: Vec<MessageKey>,
    /// Se guarda junto con los cambios de esta página; permite continuar desde aquí.
    pub cursor: SyncCursor,
    /// Quedan páginas por pedir ahora mismo.
    pub has_more: bool,
}

#[derive(Clone, PartialEq, Eq)]
pub struct Address {
    pub name: Option<String>,
    pub email: String,
}

impl fmt::Debug for Address {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Address").finish_non_exhaustive()
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Flags {
    pub seen: bool,
    pub answered: bool,
    pub flagged: bool,
    pub draft: bool,
}

/// Cambio incremental sobre un mensaje: solo toca lo indicado y deja el resto como está,
/// así no pisa lo que otro cliente haya cambiado a la vez.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Change {
    pub seen: Option<bool>,
    pub flagged: Option<bool>,
    /// Ids de buzón a los que añadir el mensaje (etiquetar, o mover junto con `remove`).
    pub add: Vec<String>,
    /// Ids de buzón de los que quitarlo.
    pub remove: Vec<String>,
}

#[derive(Clone, PartialEq, Eq)]
pub struct MessageHeader {
    pub key: MessageKey,
    /// Buzones en los que está el mensaje: varios en Gmail (etiquetas), uno en Outlook.
    pub mailboxes: Vec<String>,
    /// Cabecera `Message-ID`; hace falta para responder.
    pub message_id: Option<String>,
    /// Cabecera `References`; hace falta para responder dentro del hilo.
    pub references: Vec<String>,
    pub subject: Option<String>,
    pub from: Option<Address>,
    /// `Reply-To` header, empty if it has none. `None` if not known: the message was kept before
    /// nido asked for it. Not to be trusted: the sender writes it.
    pub reply_to: Option<Vec<Address>>,
    /// The mail server confirmed that it comes from the domain of `from`. `false` too if it does
    /// not say, or nido does not know how to ask it.
    pub verified: bool,
    pub to: Vec<Address>,
    pub cc: Vec<Address>,
    pub date: Option<Timestamp>,
    pub flags: Flags,
    /// Conversación a la que pertenece, opaca como `key.id`. `None` si el proveedor no agrupa.
    pub thread_id: Option<String>,
    /// Primeras palabras del cuerpo, como texto plano, para la lista. No fiable.
    pub snippet: Option<String>,
    /// Tamaño aproximado del mensaje entero, en bytes, si el servidor lo da.
    pub size: Option<u64>,
}

impl fmt::Debug for MessageHeader {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("MessageHeader")
            .field("key", &self.key)
            .field("mailboxes", &self.mailboxes)
            .field("date", &self.date)
            .field("flags", &self.flags)
            .finish_non_exhaustive()
    }
}

/// Bandeja que reúne las de todas las cuentas.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SmartMailbox {
    /// Los buzones con ese rol de todas las cuentas («Todas las bandejas de entrada»).
    Role(MailboxRole),
    /// Conversaciones con algún mensaje sin leer, en cualquier buzón salvo papelera y spam.
    Unread,
    /// Conversaciones con algún mensaje destacado.
    Starred,
    /// With the address of the account itself among the recipients, not an alias or a list.
    ToMe,
    /// With attachments, of the messages whose body is kept (as `Listing::attachments`).
    Attachments,
    /// Dated since midnight, in the time zone of the computer.
    Today,
    /// The conversations the person muted (see `Mutes`).
    Muted,
    /// The conversations with a flag (see `FlaggedThreads`), not the starred ones.
    Flagged,
}

/// Qué conversaciones muestra una lista.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Scope {
    /// Un buzón de una cuenta.
    Mailbox { account: AccountId, mailbox: String },
    /// Una bandeja unificada de todas las cuentas.
    Smart(SmartMailbox),
}

/// What conversations are sorted by. Each one starts with what is looked for most: the newest, the
/// biggest, or A to Z.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum SortBy {
    #[default]
    Date,
    /// Of the biggest message. Those of unknown size go last.
    Size,
    /// Without `Re:`, `Fwd:` and the like, case nor accents.
    Subject,
}

/// Which messages of a `Scope` a list shows, and in what order. By default, all, newest first.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Listing {
    pub by: SortBy,
    pub reversed: bool,
    /// Only unread messages.
    pub unread: bool,
    /// Only messages known to have attachments: those whose body is kept (see `save_body`).
    pub attachments: bool,
    /// Skips the conversations before this moment in the order of the list: newer ones, or older ones
    /// if `reversed`. Only by date, and it does not change `message_count`.
    pub start: Option<Timestamp>,
}

/// Una conversación, tal y como se ve en una lista de mensajes.
#[derive(Clone, PartialEq, Eq)]
pub struct ThreadSummary {
    /// Clave de la conversación dentro de su cuenta (`latest.key.account`): `thread_id` del último
    /// mensaje o, si no tiene, su `key.id`. Solo es única junto con la cuenta.
    pub id: String,
    /// El mensaje más reciente de la conversación.
    pub latest: MessageHeader,
    /// Mensajes de la conversación en la copia local (sin papelera ni spam).
    pub messages: usize,
    /// De ellos, los no leídos.
    pub unread: usize,
    /// Remitentes distintos, del más antiguo al más reciente.
    pub participants: Vec<Address>,
}

impl fmt::Debug for ThreadSummary {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ThreadSummary")
            .field("id", &self.id)
            .field("messages", &self.messages)
            .field("unread", &self.unread)
            .finish_non_exhaustive()
    }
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

/// Adjunto de un mensaje, con su contenido ya decodificado. Nombre, tipo y contenido los escribe
/// el remitente (no fiables); el adaptador ya entrega el nombre saneado para usarlo como archivo.
/// `Debug` omite el nombre y el contenido.
#[derive(Clone, PartialEq, Eq)]
pub struct Attachment {
    pub filename: Option<String>,
    pub content_type: String,
    pub data: Vec<u8>,
}

impl fmt::Debug for Attachment {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Attachment")
            .field("content_type", &self.content_type)
            .field("size", &self.data.len())
            .finish_non_exhaustive()
    }
}

/// Lo que se sabe de un adjunto sin tener su contenido.
/// `Debug` omite el nombre.
#[derive(Clone, PartialEq, Eq)]
pub struct AttachmentInfo {
    pub filename: Option<String>,
    pub content_type: String,
    pub size: usize,
}

impl fmt::Debug for AttachmentInfo {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("AttachmentInfo")
            .field("content_type", &self.content_type)
            .field("size", &self.size)
            .finish_non_exhaustive()
    }
}

impl From<&Attachment> for AttachmentInfo {
    fn from(a: &Attachment) -> Self {
        Self {
            filename: a.filename.clone(),
            content_type: a.content_type.clone(),
            size: a.data.len(),
        }
    }
}

/// Un mensaje para leerlo: cabecera, cuerpo y adjuntos sin contenido (se piden aparte).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StoredMessage {
    pub header: MessageHeader,
    pub body: MessageBody,
    pub attachments: Vec<AttachmentInfo>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Message {
    pub header: MessageHeader,
    pub body: MessageBody,
    pub attachments: Vec<Attachment>,
}

#[derive(Clone, PartialEq, Eq)]
pub struct OutgoingMessage {
    pub from: Address,
    pub to: Vec<Address>,
    pub cc: Vec<Address>,
    pub bcc: Vec<Address>,
    /// `Reply-To`: where the answers go, if not to `from`.
    pub reply_to: Vec<Address>,
    pub subject: String,
    pub body: MessageBody,
    /// `Message-ID` del mensaje al que se responde.
    pub in_reply_to: Option<String>,
    /// `Message-ID` de todo el hilo, del más antiguo al más reciente.
    pub references: Vec<String>,
    /// The provider's id of the conversation it answers, to keep it there.
    pub thread_id: Option<String>,
    pub attachments: Vec<OutgoingAttachment>,
}

/// A message of the outbox.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Queued {
    pub id: i64,
    pub message: OutgoingMessage,
    pub delivery: Delivery,
}

/// A message of the outbox as it is listed, without its content.
#[derive(Clone, PartialEq, Eq)]
pub struct Waiting {
    pub id: i64,
    pub account: AccountId,
    pub to: Vec<Address>,
    pub subject: String,
    /// When it went into the outbox, in Unix seconds; `None` in the ones from before it was noted.
    pub date: Option<i64>,
    pub delivery: Delivery,
}

/// How far a message of the outbox has got.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Delivery {
    /// The provider's draft it is sent from. Sending uses it up, so it cannot go out twice.
    pub draft: Option<String>,
    /// The draft may have been sent without the answer getting here.
    pub tried: bool,
    /// It is not tried again until the person decides.
    pub held: Option<Held>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Held {
    /// The provider does not take the message.
    Rejected,
    /// Its draft is gone: deleted or sent from elsewhere, or sent by us if it was `tried`.
    DraftGone,
    /// It is being written again. It stays here until the new version is safe.
    Editing,
    /// Just sent: kept a few seconds so that it can be taken back. The window releases it; one
    /// left over from a window that closed is released when nido opens.
    Undo,
}

/// A signature the person wrote, kept on this computer.
#[derive(Clone, PartialEq, Eq)]
pub struct Signature {
    pub id: i64,
    pub name: String,
    /// With the formatting nido can edit, already clean.
    pub html: String,
    /// The one a new message of its account starts with.
    pub default: bool,
    /// It has a picture, which goes in the message under the text (see `SignatureImage`).
    pub image: bool,
}

/// A design for signatures that the person made: HTML with holes written `{{like this}}`, which
/// the window fills in from a form. Kept per account; it holds layout, not what fills it.
#[derive(Clone, PartialEq, Eq)]
pub struct SignatureTemplate {
    pub id: i64,
    pub name: String,
    /// Clean, as a signature is.
    pub html: String,
}

impl fmt::Debug for SignatureTemplate {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("SignatureTemplate")
            .field("id", &self.id)
            .finish_non_exhaustive()
    }
}

/// The picture of a signature: a logo or a photo that travels inside the message. The adapter
/// keeps it; the use case checks it before. `Debug` shows only the size.
#[derive(Clone, PartialEq, Eq)]
pub struct SignatureImage {
    /// `image/png`, `image/jpeg` or `image/gif`.
    pub content_type: String,
    pub data: Vec<u8>,
}

/// Where the photo of a contact is. The address is in lower case.
#[derive(Clone, PartialEq, Eq)]
pub struct ContactPhoto {
    pub email: String,
    pub url: String,
}

impl fmt::Debug for ContactPhoto {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ContactPhoto").finish_non_exhaustive()
    }
}

impl fmt::Debug for SignatureImage {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("SignatureImage")
            .field("content_type", &self.content_type)
            .field("size", &self.data.len())
            .finish_non_exhaustive()
    }
}

impl fmt::Debug for Signature {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Signature")
            .field("id", &self.id)
            .finish_non_exhaustive()
    }
}

/// Type of an attachment that is a whole message.
pub const MESSAGE: &str = "message/rfc822";

/// Adjunto que se envía, con su contenido. `Debug` solo muestra el tamaño.
#[derive(Clone, PartialEq, Eq)]
pub struct OutgoingAttachment {
    pub filename: String,
    pub content_type: String,
    pub data: Vec<u8>,
    /// `Some`: it goes inside the message, shown where the HTML points at it with `cid:`, and not
    /// as a file to download. Only the picture of a signature is made so.
    pub content_id: Option<String>,
}

impl fmt::Debug for OutgoingAttachment {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("OutgoingAttachment")
            .field("size", &self.data.len())
            .finish_non_exhaustive()
    }
}

impl fmt::Debug for OutgoingMessage {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("OutgoingMessage")
            .field("body", &self.body)
            .finish_non_exhaustive()
    }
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
    fn los_datos_personales_no_se_muestran_en_debug() {
        let ana = Address {
            name: Some("privado".into()),
            email: "privado@example.com".into(),
        };
        let account = Account {
            id: AccountId("1".into()),
            email: ana.email.clone(),
            provider: "gmail".into(),
        };
        let header = MessageHeader {
            verified: false,
            key: MessageKey {
                account: account.id.clone(),
                id: "m1".into(),
            },
            mailboxes: vec![],
            message_id: Some("privado".into()),
            references: vec!["privado".into()],
            subject: Some("privado".into()),
            from: Some(ana.clone()),
            reply_to: Some(vec![ana.clone()]),
            to: vec![ana.clone()],
            cc: vec![ana.clone()],
            date: None,
            flags: Flags::default(),
            thread_id: Some("privado".into()),
            snippet: Some("privado".into()),
            size: Some(1),
        };
        let outgoing = OutgoingMessage {
            from: ana.clone(),
            to: vec![ana.clone()],
            cc: vec![ana.clone()],
            bcc: vec![ana.clone()],
            reply_to: vec![],
            subject: "privado".into(),
            body: MessageBody::default(),
            in_reply_to: Some("privado".into()),
            references: vec!["privado".into()],
            thread_id: None,
            attachments: vec![OutgoingAttachment {
                filename: "privado.txt".into(),
                content_type: "text/plain".into(),
                data: b"privado".to_vec(),
                content_id: None,
            }],
        };
        let info = AttachmentInfo {
            filename: Some("privado.txt".into()),
            content_type: "text/plain".into(),
            size: 7,
        };
        let scope = Scope::Mailbox {
            account: AccountId("privado".into()),
            mailbox: "INBOX".into(),
        };
        let out = format!("{ana:?} {account:?} {header:?} {outgoing:?} {scope:?} {info:?}");
        assert!(!out.contains("privado"), "{out}");
        assert!(out.contains("m1"));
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
