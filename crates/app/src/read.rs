//! Reading a message: from the local copy if its body was kept, otherwise from the server.

use nido_domain::error::{Error, Result};
use nido_domain::model::{Attachment, AttachmentInfo, MessageKey, StoredMessage};
use nido_domain::ports::{MailBackend, MessageStore};

/// The message with its body and its attachments (without contents). A kept body is read with no
/// network; otherwise it is fetched and kept for next time, if it fits.
pub async fn read_message<B, S>(backend: &B, store: &S, key: &MessageKey) -> Result<StoredMessage>
where
    B: MailBackend + Sync,
    S: MessageStore + Sync,
{
    if let Some(message) = store.body(key)? {
        return Ok(message);
    }
    let message = backend.fetch_message(key).await?;
    let attachments: Vec<AttachmentInfo> = message.attachments.iter().map(Into::into).collect();
    // Keeping it is only a speed-up: if it fails, the message is read all the same.
    let _ = store.save_body(key, &message.body, &attachments);
    Ok(StoredMessage {
        header: message.header,
        body: message.body,
        attachments,
    })
}

/// The contents of attachment number `index` (its position in `StoredMessage::attachments`).
/// Contents are never kept locally: they are fetched when the person asks for them.
pub async fn read_attachment<B: MailBackend + Sync>(
    backend: &B,
    key: &MessageKey,
    index: usize,
) -> Result<Attachment> {
    let message = backend.fetch_message(key).await?;
    message
        .attachments
        .into_iter()
        .nth(index)
        .ok_or(Error::NotFound)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::{Local, Server, key, text};
    use std::sync::atomic::Ordering;

    #[tokio::test]
    async fn the_first_read_fetches_and_keeps_the_body_and_the_next_needs_no_network() {
        let server = Server {
            ids: vec!["m1"],
            ..Server::default()
        };
        let local = Local {
            known: vec!["m1"],
            ..Local::default()
        };
        let first = read_message(&server, &local, &key("m1")).await.unwrap();
        assert_eq!(first.body, text("cuerpo de m1"));
        assert_eq!(first.attachments.len(), 1);
        assert_eq!(first.attachments[0].size, 5);
        // Offline now: the kept copy is enough.
        let offline = Server {
            down: true,
            ..Server::default()
        };
        let second = read_message(&offline, &local, &key("m1")).await.unwrap();
        assert_eq!(second.body, first.body);
        assert_eq!(offline.fetches.load(Ordering::SeqCst), 0);
        assert_eq!(server.fetches.load(Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn a_message_missing_from_the_local_copy_is_still_read() {
        let server = Server {
            ids: vec!["m1"],
            ..Server::default()
        };
        let local = Local::default();
        let m = read_message(&server, &local, &key("m1")).await.unwrap();
        assert_eq!(m.body, text("cuerpo de m1"));
        assert!(local.bodies.lock().unwrap().is_empty());
    }

    #[tokio::test]
    async fn an_attachment_is_fetched_by_position_and_a_wrong_position_is_not_found() {
        let server = Server {
            ids: vec!["m1"],
            ..Server::default()
        };
        assert_eq!(
            read_attachment(&server, &key("m1"), 0).await.unwrap().data,
            b"datos"
        );
        assert!(matches!(
            read_attachment(&server, &key("m1"), 1).await,
            Err(Error::NotFound)
        ));
        assert!(matches!(
            read_attachment(&server, &key("zz"), 0).await,
            Err(Error::NotFound)
        ));
    }
}
