//! Puertos: lo que el núcleo necesita del mundo exterior. Los implementan los adaptadores.
//!
//! **Provisionales**: se afinan en las fases 3 a 5, cuando se vea cómo responde Gmail de verdad.
//!
//! Los métodos asíncronos devuelven `impl Future + Send` para poder usarse con `tokio::spawn`.
//! Los casos de uso de `app` son genéricos sobre estos traits (sin `dyn`).

use crate::error::Result;
use crate::model::{
    AccountId, Flags, Mailbox, MailboxStatus, Message, MessageHeader, MessageKey, OutgoingMessage,
    Secret,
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

    fn mailbox_status(&self, mailbox: &str) -> impl Future<Output = Result<MailboxStatus>> + Send;

    /// Cabeceras de los mensajes con `uid >= from_uid`.
    fn fetch_headers(
        &self,
        mailbox: &str,
        from_uid: u32,
    ) -> impl Future<Output = Result<Vec<MessageHeader>>> + Send;

    fn fetch_message(&self, key: &MessageKey) -> impl Future<Output = Result<Message>> + Send;

    fn set_flags(&self, key: &MessageKey, flags: Flags) -> impl Future<Output = Result<()>> + Send;
}

pub trait MailSender {
    fn send(&self, message: &OutgoingMessage) -> impl Future<Output = Result<()>> + Send;
}

/// Copia local de cabeceras. Síncrono: SQLite lo es; el adaptador decide en qué hilo ejecutarlo.
pub trait MessageStore {
    fn save_headers(&self, headers: &[MessageHeader]) -> Result<()>;
    fn headers(&self, account: &AccountId, mailbox: &str) -> Result<Vec<MessageHeader>>;
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::Error;
    use crate::model::{MailboxRole, MessageBody};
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

    struct FakeBackend {
        headers: Vec<MessageHeader>,
    }

    fn header(uid: u32, seen: bool) -> MessageHeader {
        MessageHeader {
            key: MessageKey {
                account: AccountId("a".into()),
                mailbox: "INBOX".into(),
                uid_validity: 1,
                uid,
            },
            provider_msg_id: None,
            subject: None,
            from: None,
            to: vec![],
            date: None,
            flags: Flags {
                seen,
                ..Flags::default()
            },
            labels: vec![],
        }
    }

    impl MailBackend for FakeBackend {
        async fn list_mailboxes(&self) -> Result<Vec<Mailbox>> {
            Ok(vec![Mailbox {
                name: "INBOX".into(),
                role: Some(MailboxRole::Inbox),
            }])
        }
        async fn mailbox_status(&self, _: &str) -> Result<MailboxStatus> {
            Ok(MailboxStatus {
                uid_validity: 1,
                uid_next: 10,
            })
        }
        async fn fetch_headers(&self, _: &str, from_uid: u32) -> Result<Vec<MessageHeader>> {
            Ok(self
                .headers
                .iter()
                .filter(|h| h.key.uid >= from_uid)
                .cloned()
                .collect())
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
            })
        }
        async fn set_flags(&self, _: &MessageKey, _: Flags) -> Result<()> {
            Err(Error::Unsupported("set_flags"))
        }
    }

    /// Un caso de uso genérico sobre el puerto, como los de `app`.
    async fn unread<B: MailBackend>(backend: &B, mailbox: &str) -> Result<usize> {
        let status = backend.mailbox_status(mailbox).await?;
        let headers = backend.fetch_headers(mailbox, 1).await?;
        assert_eq!(status.uid_validity, 1);
        Ok(headers.iter().filter(|h| !h.flags.seen).count())
    }

    #[test]
    fn el_puerto_se_usa_de_forma_generica() {
        let backend = FakeBackend {
            headers: vec![header(1, true), header(2, false), header(3, false)],
        };
        assert_eq!(block_on(unread(&backend, "INBOX")).unwrap(), 2);
    }

    #[test]
    fn los_futuros_de_los_puertos_son_send() {
        let backend = FakeBackend { headers: vec![] };
        assert_send(&backend.list_mailboxes());
        assert_send(&unread(&backend, "INBOX"));
    }

    #[test]
    fn errores_distinguibles() {
        let backend = FakeBackend { headers: vec![] };
        let key = header(1, false).key;
        assert!(matches!(
            block_on(backend.fetch_message(&key)),
            Err(Error::NotFound)
        ));
        assert!(matches!(
            block_on(backend.set_flags(&key, Flags::default())),
            Err(Error::Unsupported(_))
        ));
    }
}
