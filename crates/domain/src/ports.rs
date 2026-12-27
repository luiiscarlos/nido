//! Puertos: lo que el núcleo necesita del mundo exterior. Los implementan los adaptadores.
//!
//! No asumen ningún protocolo: cada proveedor los implementa con su API nativa.
//!
//! **Provisionales**: se afinan en las fases 3 a 5, cuando se vea cómo responde Gmail de verdad.
//!
//! Los métodos asíncronos devuelven `impl Future + Send` para poder usarse con `tokio::spawn`.
//! Los casos de uso de `app` son genéricos sobre estos traits (sin `dyn`).

use crate::error::{Error, Result};
use crate::model::{
    Account, AccountId, Address, Attachment, AttachmentInfo, Change, ContactPhoto, Delivery,
    Listing, Mailbox, MailboxRole, Message, MessageBody, MessageHeader, MessageKey,
    OutgoingMessage, Queued, Scope, Secret, Signature, SignatureImage, SignatureTemplate,
    StoredMessage, SyncCursor, SyncPage, ThreadSummary, Timestamp, Waiting,
};

/// Entrega un access token válido para una cuenta, renovándolo si hace falta.
pub trait Authenticator {
    fn access_token(&self, account: &AccountId) -> impl Future<Output = Result<Secret>> + Send;
}

/// Guarda el material secreto de larga duración (refresh token) fuera de la base de datos.
pub trait TokenStore {
    fn load(&self, account: &AccountId) -> Result<Option<Secret>>;
    fn save(&self, account: &AccountId, token: &Secret) -> Result<()>;
    fn delete(&self, account: &AccountId) -> Result<()>;
}

/// Lectura y modificación del buzón remoto de **una** cuenta.
pub trait MailBackend {
    fn list_mailboxes(&self) -> impl Future<Output = Result<Vec<Mailbox>>> + Send;

    /// Cambios desde `cursor`, en páginas acotadas. `None` empieza de cero.
    /// Devuelve `Error::CursorExpired` si el servidor ya no acepta el cursor: al empezar de cero,
    /// `removed` no incluye lo borrado antes, así que quien llama debe quitar lo que no reaparezca.
    fn sync(&self, cursor: Option<&SyncCursor>) -> impl Future<Output = Result<SyncPage>> + Send;

    fn fetch_message(&self, key: &MessageKey) -> impl Future<Output = Result<Message>> + Send;

    /// The message as it was received, as a file to attach to another one. Without its hidden
    /// recipients: what the person sent has them.
    fn fetch_original(&self, key: &MessageKey) -> impl Future<Output = Result<Attachment>> + Send;

    /// The message as it is read: body and attachment list, without their contents. Providers
    /// that can leave the attachments on the server override this.
    fn fetch_body(&self, key: &MessageKey) -> impl Future<Output = Result<StoredMessage>> + Send
    where
        Self: Sync,
    {
        async move {
            let message = self.fetch_message(key).await?;
            Ok(StoredMessage {
                attachments: message.attachments.iter().map(Into::into).collect(),
                header: message.header,
                body: message.body,
            })
        }
    }

    /// Attachment number `index`, numbered as in the list `fetch_body` returns.
    fn fetch_attachment(
        &self,
        key: &MessageKey,
        index: usize,
    ) -> impl Future<Output = Result<Attachment>> + Send
    where
        Self: Sync,
    {
        async move {
            let message = self.fetch_message(key).await?;
            message
                .attachments
                .into_iter()
                .nth(index)
                .ok_or(Error::NotFound)
        }
    }

    fn modify(&self, key: &MessageKey, change: &Change) -> impl Future<Output = Result<()>> + Send;

    /// Borrar es mover a la papelera: el mensaje se puede recuperar.
    fn trash(&self, key: &MessageKey) -> impl Future<Output = Result<()>> + Send;

    /// Searches on the server, also in the bodies and attachments not kept here. `query` is read
    /// as in `query::Query`; what the server cannot look for is left to the local search. At most
    /// `limit` results, newest first.
    fn search(
        &self,
        query: &str,
        limit: usize,
    ) -> impl Future<Output = Result<Vec<MessageHeader>>> + Send;
}

pub trait MailSender {
    fn send(&self, message: &OutgoingMessage) -> impl Future<Output = Result<()>> + Send;
}

/// Labels of the person on the server. Only for providers that have them: folders are not labels.
pub trait MailLabels {
    fn create_label(&self, name: &str) -> impl Future<Output = Result<Mailbox>> + Send;

    fn rename_label(&self, id: &str, name: &str) -> impl Future<Output = Result<()>> + Send;

    /// Its messages stay, without it. `NotFound`: there is no such label any more.
    fn delete_label(&self, id: &str) -> impl Future<Output = Result<()>> + Send;

    /// `color`: one of those the provider offers.
    fn set_label_color(&self, id: &str, color: &str) -> impl Future<Output = Result<()>> + Send;
}

/// Drafts kept by the provider, so they can also be finished elsewhere. Each has an opaque id that
/// does not change, unlike the id of its message, which may with every save.
pub trait MailDrafts {
    /// Creates a draft, or replaces the one with that id. Returns its id. The message may have no
    /// recipients yet. `NotFound`: there is no such draft any more (sent or deleted elsewhere).
    fn save_draft(
        &self,
        id: Option<&str>,
        message: &OutgoingMessage,
    ) -> impl Future<Output = Result<String>> + Send;

    /// Sends `message` as the final version of a draft, which stops existing. `NotFound` as above:
    /// nothing was sent.
    fn send_draft(
        &self,
        id: &str,
        message: &OutgoingMessage,
    ) -> impl Future<Output = Result<()>> + Send;

    /// Deletes it for good: a draft does not go through the trash.
    fn delete_draft(&self, id: &str) -> impl Future<Output = Result<()>> + Send;

    /// The draft a message belongs to, with its id. `body.html` is only there if the draft has
    /// formatting; `body.text` always is.
    fn open_draft(
        &self,
        key: &MessageKey,
    ) -> impl Future<Output = Result<(String, OutgoingMessage)>> + Send;
}

/// Copia local de cuentas, buzones y cabeceras. Síncrono, como SQLite: bloquea el hilo de quien
/// lo llama, así que los casos de uso asíncronos lo invocan con `spawn_blocking` (o equivalente).
pub trait MessageStore {
    fn save_account(&self, account: &Account) -> Result<()>;
    fn accounts(&self) -> Result<Vec<Account>>;

    /// Sustituye la lista de buzones de la cuenta.
    fn save_mailboxes(&self, account: &AccountId, mailboxes: &[Mailbox]) -> Result<()>;
    fn mailboxes(&self, account: &AccountId) -> Result<Vec<Mailbox>>;

    /// Aplica cambios, borrados y cursor de una página en una sola transacción: un corte no
    /// deja la copia a medias. Falla si algún mensaje es de otra cuenta.
    fn apply_page(&self, account: &AccountId, page: &SyncPage) -> Result<()>;
    /// Cursor de la última página aplicada; `None` si aún no se ha sincronizado.
    fn cursor(&self, account: &AccountId) -> Result<Option<SyncCursor>>;
    /// Ids de todos los mensajes de la cuenta; sirve para quitar los que ya no existen.
    fn message_ids(&self, account: &AccountId) -> Result<Vec<String>>;

    /// Cabeceras de un buzón, de la más reciente a la más antigua. `limit` y `offset` paginan.
    fn headers(
        &self,
        account: &AccountId,
        mailbox: &str,
        limit: usize,
        offset: usize,
    ) -> Result<Vec<MessageHeader>>;

    /// Conversaciones con algún mensaje del ámbito que pase los filtros de `listing`, en su orden
    /// (por fecha: la del más reciente de esos mensajes), sin las fijadas (ver `pinned_threads`). Cada resumen cuenta toda la conversación, sin papelera ni spam
    /// (salvo al mirar la papelera o el spam). `limit` y `offset` paginan.
    fn threads(
        &self,
        scope: &Scope,
        listing: &Listing,
        limit: usize,
        offset: usize,
    ) -> Result<Vec<ThreadSummary>>;

    /// Las conversaciones fijadas del ámbito, para mostrarlas aparte, arriba.
    fn pinned_threads(&self, scope: &Scope, listing: &Listing) -> Result<Vec<ThreadSummary>>;

    /// Fija o desfija una conversación (`ThreadSummary::id`). Es un estado solo local.
    fn set_pinned(&self, account: &AccountId, thread: &str, pinned: bool) -> Result<()>;

    /// Conversations with an unread message in the scope itself, pinned ones included. An unread
    /// message of the conversation that is somewhere else does not count.
    fn unread_count(&self, scope: &Scope) -> Result<usize>;

    /// Messages (not conversations) in the scope that pass the filters.
    fn message_count(&self, scope: &Scope, listing: &Listing) -> Result<usize>;

    /// Cabecera de un mensaje de la copia local.
    fn header(&self, key: &MessageKey) -> Result<Option<MessageHeader>>;

    /// Cuerpo guardado de un mensaje, con sus adjuntos sin contenido. `None` si no se ha guardado.
    fn body(&self, key: &MessageKey) -> Result<Option<StoredMessage>>;

    /// The first `chars` characters of a kept body, as plain text. `None` if it is not kept.
    fn body_start(&self, key: &MessageKey, chars: usize) -> Result<Option<String>>;

    /// Guarda el cuerpo y la lista de adjuntos de un mensaje que ya está en la copia local, y los
    /// indexa para la búsqueda. Devuelve si lo guardó: no lo hace (sin error) si el cuerpo es demasiado
    /// grande, que se pedirá al servidor cada vez, o si el mensaje no está en la copia local.
    fn save_body(
        &self,
        key: &MessageKey,
        body: &MessageBody,
        attachments: &[AttachmentInfo],
    ) -> Result<bool>;

    /// Mensajes sin cuerpo guardado, desde `since` (segundos Unix), de hasta `max_size` bytes,
    /// más recientes primero y sin papelera ni spam. Los de tamaño desconocido no salen.
    fn uncached(
        &self,
        account: &AccountId,
        since: Timestamp,
        max_size: u64,
        limit: usize,
    ) -> Result<Vec<MessageKey>>;

    /// Mensajes de una conversación (su `ThreadSummary::id`), del más antiguo al más reciente.
    /// Without `within`, the trash and spam are left out; with it, only the messages in the
    /// mailbox of that role (what its view shows of the conversation).
    fn thread(
        &self,
        account: &AccountId,
        id: &str,
        within: Option<MailboxRole>,
    ) -> Result<Vec<MessageHeader>>;

    /// The `unread_count` of each mailbox of an account. Only the mailboxes that have any.
    fn unread_counts(&self, account: &AccountId) -> Result<Vec<(String, usize)>>;

    /// Aplica un cambio a la copia local, igual que el servidor tras un `modify` correcto. Si el
    /// mensaje no está en local no hace nada: llegará con la siguiente sincronización.
    fn apply_change(&self, key: &MessageKey, change: &Change) -> Result<()>;

    /// Deja el mensaje solo en el buzón de la papelera, igual que tras `trash`.
    fn apply_trash(&self, key: &MessageKey, trash_mailbox: &str) -> Result<()>;

    /// Searches the local copy, without network. `query` is read as in `query::Query`; words match
    /// by prefix, whatever their case and accents. The trash and spam are left out unless the
    /// query names them. Newest first, at most `limit`.
    fn search(&self, account: &AccountId, query: &str, limit: usize) -> Result<Vec<MessageHeader>>;
}

/// Muted conversations (`ThreadSummary::id`): what arrives in them leaves the inbox. Kept only on
/// this computer.
pub trait Mutes {
    /// What is already in the conversation counts as dealt with.
    fn set_muted(&self, account: &AccountId, thread: &str, muted: bool) -> Result<()>;
    fn is_muted(&self, account: &AccountId, thread: &str) -> Result<bool>;
    /// Messages in the inbox that arrived in a muted conversation and are not dealt with yet,
    /// oldest first.
    fn muted_arrivals(&self, account: &AccountId) -> Result<Vec<MessageKey>>;
    /// Deals with a message, and with the older ones of its conversation.
    fn settle_muted(&self, key: &MessageKey) -> Result<()>;
}

/// Conversations with a flag (`ThreadSummary::id`), which is not the star (`Flags::flagged`). Kept
/// only on this computer: Gmail has nothing like it, and in IMAP the star is already `\Flagged`.
pub trait FlaggedThreads {
    fn set_thread_flag(&self, account: &AccountId, thread: &str, on: bool) -> Result<()>;
    fn has_thread_flag(&self, account: &AccountId, thread: &str) -> Result<bool>;
}

/// People the account has written to or heard from, to suggest as recipients. Read from the mail
/// already kept on this computer.
pub trait Contacts {
    /// Up to `limit` addresses of `account` whose name or address contains `text`, the most
    /// frequent first. Never the account's own address, nor those only seen in trash or spam.
    fn contacts(&self, account: &AccountId, text: &str, limit: usize) -> Result<Vec<Address>>;
}

/// The photos of the person's contacts, for the providers that have them.
pub trait ContactPhotos {
    /// Where each one is, without repeating an address. `Error::Unsupported` if the person did not
    /// give permission.
    fn contact_photos(&self) -> impl Future<Output = Result<Vec<ContactPhoto>>> + Send;
    /// The bytes of one, as they come: not to be trusted.
    fn contact_photo(&self, url: &str) -> impl Future<Output = Result<Vec<u8>>> + Send;
}

/// The authority that signs the certificates of the logos.
pub trait Revocations {
    /// The ones of `serials`, in hexadecimal, that it has revoked. An error if it cannot be known.
    fn revoked(&self, serials: &[&str]) -> impl Future<Output = Result<Vec<String>>> + Send;
}

/// The photos of the contacts kept on this computer.
pub trait PhotoStore {
    fn photo_sources(&self, account: &AccountId) -> Result<Vec<ContactPhoto>>;
    /// `image`: already checked. In place of the one of that address, if there was one.
    fn save_photo(
        &self,
        account: &AccountId,
        photo: &ContactPhoto,
        image: &SignatureImage,
    ) -> Result<()>;
    fn remove_photo(&self, account: &AccountId, email: &str) -> Result<()>;
    /// `email`: in any case.
    fn photo(&self, account: &AccountId, email: &str) -> Result<Option<SignatureImage>>;
    /// The ones of every account.
    fn remove_photos(&self) -> Result<()>;
}

/// Signatures, several per account and at most one the default. Kept only on this computer.
pub trait Signatures {
    /// In the order they were made.
    fn signatures(&self, account: &AccountId) -> Result<Vec<Signature>>;
    fn signature(&self, account: &AccountId, id: i64) -> Result<Option<Signature>>;
    /// `id`: `None` makes a new one, which is the default if it is the first of the account.
    /// Returns its id. The adapter refuses what is too big, but does not clean `html`.
    fn save_signature(
        &self,
        account: &AccountId,
        id: Option<i64>,
        name: &str,
        html: &str,
    ) -> Result<i64>;
    fn delete_signature(&self, account: &AccountId, id: i64) -> Result<()>;
    /// `None`: no signature is the default.
    fn set_default_signature(&self, account: &AccountId, id: Option<i64>) -> Result<()>;
    /// The picture of a signature, if it has one. Listing the signatures does not read it.
    fn signature_image(&self, account: &AccountId, id: i64) -> Result<Option<SignatureImage>>;
    /// `None` takes it away. The adapter refuses what is too big, but does not look at what the
    /// picture is made of: that is checked before.
    fn set_signature_image(
        &self,
        account: &AccountId,
        id: i64,
        image: Option<&SignatureImage>,
    ) -> Result<()>;
}

/// The designs of signature an account keeps (see `SignatureTemplate`).
pub trait SignatureTemplates {
    /// In the order they were made.
    fn signature_templates(&self, account: &AccountId) -> Result<Vec<SignatureTemplate>>;
    /// Makes a new one and returns its id. The adapter refuses what is too big or too many, but
    /// does not clean `html`.
    fn save_signature_template(&self, account: &AccountId, name: &str, html: &str) -> Result<i64>;
    fn delete_signature_template(&self, account: &AccountId, id: i64) -> Result<()>;
}

/// Mail waiting to be sent, kept until the provider has taken it. Never logged: it is whole messages.
pub trait Outbox {
    /// `draft`: the provider's draft it finishes, if there is one. Returns its id.
    fn enqueue(
        &self,
        account: &AccountId,
        message: &OutgoingMessage,
        draft: Option<&str>,
    ) -> Result<i64>;
    /// The oldest one of the account after `after` (0: from the start) that is not held.
    fn next_queued(&self, account: &AccountId, after: i64) -> Result<Option<Queued>>;
    fn queued(&self, id: i64) -> Result<Option<Queued>>;
    /// Everything in it, held or not, oldest first.
    fn waiting(&self) -> Result<Vec<Waiting>>;
    fn set_delivery(&self, id: i64, delivery: &Delivery) -> Result<()>;
    /// Sent or discarded.
    fn dequeue(&self, id: i64) -> Result<()>;
}

/// Preferencias locales de la persona (orden y visibilidad de las bandejas, por ejemplo): pares
/// clave-valor de texto que solo interpreta quien las guarda. Nunca guardar secretos aquí.
pub trait Preferences {
    fn preference(&self, key: &str) -> Result<Option<String>>;
    /// Falla si la clave no es válida (1 a 64 caracteres: letras, cifras, `.`, `_` o `-`) o el
    /// valor pasa de 64 KiB.
    fn set_preference(&self, key: &str, value: &str) -> Result<()>;
}

/// Spell checking in one language.
pub trait SpellChecker {
    fn knows(&self, word: &str) -> bool;
    /// The best first; empty if it finds nothing close.
    fn suggest(&self, word: &str) -> Vec<String>;
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::Error;
    use crate::model::{Flags, MailboxRole, MessageBody};
    use std::collections::BTreeMap;
    use std::pin::pin;
    use std::task::{Context, Poll, Waker};

    /// Ejecutor mínimo para futuros que ya están listos; evita depender de tokio en `domain`.
    fn block_on<F: Future>(f: F) -> F::Output {
        let mut f = pin!(f);
        let mut cx = Context::from_waker(Waker::noop());
        match f.as_mut().poll(&mut cx) {
            Poll::Ready(v) => v,
            Poll::Pending => panic!("el futuro de prueba debería estar listo"),
        }
    }

    fn assert_send<T: Send>(_: &T) {}

    /// Entrega los mensajes de uno en uno; el cursor es la posición. Al final borra el primero.
    struct FakeBackend {
        headers: Vec<MessageHeader>,
    }

    fn header(id: &str, seen: bool) -> MessageHeader {
        MessageHeader {
            verified: false,
            thread_id: None,
            snippet: None,
            size: None,
            key: MessageKey {
                account: AccountId("a".into()),
                id: id.into(),
            },
            mailboxes: vec!["INBOX".into()],
            message_id: None,
            references: vec![],
            subject: None,
            from: None,
            reply_to: None,
            to: vec![],
            cc: vec![],
            date: None,
            flags: Flags {
                seen,
                ..Flags::default()
            },
        }
    }

    impl MailBackend for FakeBackend {
        async fn list_mailboxes(&self) -> Result<Vec<Mailbox>> {
            Ok(vec![Mailbox {
                id: "INBOX".into(),
                name: "INBOX".into(),
                role: Some(MailboxRole::Inbox),
                color: None,
            }])
        }
        async fn sync(&self, cursor: Option<&SyncCursor>) -> Result<SyncPage> {
            let pos = match cursor {
                None => 0,
                Some(c) => c.0.parse::<usize>().map_err(|_| Error::CursorExpired)?,
            };
            let has_more = pos < self.headers.len();
            Ok(SyncPage {
                changed: self.headers.get(pos).cloned().into_iter().collect(),
                removed: if has_more {
                    vec![]
                } else {
                    self.headers
                        .first()
                        .map(|h| h.key.clone())
                        .into_iter()
                        .collect()
                },
                cursor: SyncCursor((pos + 1).to_string()),
                has_more,
            })
        }
        async fn fetch_original(&self, _: &MessageKey) -> Result<Attachment> {
            unimplemented!()
        }
        async fn fetch_message(&self, key: &MessageKey) -> Result<Message> {
            let header = self
                .headers
                .iter()
                .find(|h| &h.key == key)
                .cloned()
                .ok_or(Error::NotFound)?;
            Ok(Message {
                header,
                body: MessageBody::default(),
                attachments: vec![],
            })
        }
        async fn modify(&self, _: &MessageKey, _: &Change) -> Result<()> {
            Err(Error::Unsupported("modify"))
        }
        async fn trash(&self, _: &MessageKey) -> Result<()> {
            Err(Error::Unsupported("trash"))
        }
        async fn search(&self, _: &str, _: usize) -> Result<Vec<MessageHeader>> {
            Err(Error::Unsupported("search"))
        }
    }

    /// Un caso de uso genérico sobre el puerto, como los de `app`.
    async fn unread<B: MailBackend>(backend: &B) -> Result<usize> {
        let mut local = BTreeMap::new();
        let mut cursor = None;
        loop {
            let page = backend.sync(cursor.as_ref()).await?;
            for h in page.changed {
                local.insert(h.key.id.clone(), h);
            }
            for key in page.removed {
                local.remove(&key.id);
            }
            if !page.has_more {
                return Ok(local.values().filter(|h| !h.flags.seen).count());
            }
            cursor = Some(page.cursor);
        }
    }

    #[test]
    fn el_puerto_se_usa_de_forma_generica() {
        let backend = FakeBackend {
            headers: vec![header("a", false), header("b", false), header("c", true)],
        };
        // «a» se borra en la última página y «c» está leído.
        assert_eq!(block_on(unread(&backend)).unwrap(), 1);
    }

    #[test]
    fn los_futuros_de_los_puertos_son_send() {
        let backend = FakeBackend { headers: vec![] };
        assert_send(&backend.list_mailboxes());
        assert_send(&unread(&backend));
    }

    #[test]
    fn errores_distinguibles() {
        let backend = FakeBackend { headers: vec![] };
        let key = header("a", false).key;
        assert!(matches!(
            block_on(backend.fetch_message(&key)),
            Err(Error::NotFound)
        ));
        assert!(matches!(
            block_on(backend.modify(&key, &Change::default())),
            Err(Error::Unsupported(_))
        ));
        let caducado = SyncCursor("otro".into());
        assert!(matches!(
            block_on(backend.sync(Some(&caducado))),
            Err(Error::CursorExpired)
        ));
    }
}
