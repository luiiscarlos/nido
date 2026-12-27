//! Actions on messages (mark, move, label, trash): done on the server first and then mirrored in
//! the local copy, so a list shows the result at once instead of after the next sync.

use nido_domain::error::Result;
use nido_domain::model::{AccountId, Change, MailboxRole, MessageKey};
use nido_domain::ports::{MailBackend, MessageStore, Mutes};

/// Applies `change` on the server and, if that works, in the local copy. An error means nothing was
/// done. `Ok(false)` means it was done on the server but the local copy could not be updated: the
/// next sync brings it back in line.
pub async fn modify<B, S>(backend: &B, store: &S, key: &MessageKey, change: &Change) -> Result<bool>
where
    B: MailBackend + Sync,
    S: MessageStore + Sync,
{
    backend.modify(key, change).await?;
    Ok(store.apply_change(key, change).is_ok())
}

/// Moves the message to the trash on the server and in the local copy. Without a trash mailbox
/// in the local copy, only the server changes; the next sync catches up.
pub async fn trash<B, S>(backend: &B, store: &S, key: &MessageKey) -> Result<bool>
where
    B: MailBackend + Sync,
    S: MessageStore + Sync,
{
    backend.trash(key).await?;
    let Ok(mailboxes) = store.mailboxes(&key.account) else {
        return Ok(false);
    };
    Ok(mailboxes
        .iter()
        .find(|m| m.role == Some(MailboxRole::Trash))
        .is_some_and(|trash| store.apply_trash(key, &trash.id).is_ok()))
}

/// Takes out of the inbox, on the server too, what arrived in the muted conversations: no provider
/// does it for us. It stops at the first failure; the next sync goes on from there.
pub async fn archive_muted<B, S>(backend: &B, store: &S, account: &AccountId) -> Result<()>
where
    B: MailBackend + Sync,
    S: MessageStore + Mutes + Sync,
{
    let arrivals = store.muted_arrivals(account)?;
    if arrivals.is_empty() {
        return Ok(());
    }
    let inboxes = store.mailboxes(account)?;
    let archive = Change {
        remove: inboxes
            .into_iter()
            .filter(|m| m.role == Some(MailboxRole::Inbox))
            .map(|m| m.id)
            .collect(),
        ..Change::default()
    };
    for key in &arrivals {
        modify(backend, store, key, &archive).await?;
    }
    // Only now: two may have the same date, and settling one settles the other.
    arrivals.iter().try_for_each(|key| store.settle_muted(key))
}

#[cfg(test)]
mod tests {
    use super::*;
    use nido_domain::error::Error;
    use nido_domain::model::{
        Account, AttachmentInfo, Listing, Mailbox, Message, MessageBody, MessageHeader, Scope,
        StoredMessage, SyncCursor, SyncPage, ThreadSummary, Timestamp,
    };
    use std::sync::Mutex;

    struct Server {
        works: bool,
    }

    #[derive(Default)]
    struct Local {
        trash: Option<&'static str>,
        calls: Mutex<Vec<String>>,
    }

    fn key() -> MessageKey {
        MessageKey {
            account: AccountId("a".into()),
            id: "m1".into(),
        }
    }

    impl MailBackend for Server {
        async fn modify(&self, _: &MessageKey, _: &Change) -> Result<()> {
            self.works
                .then_some(())
                .ok_or(Error::Network("sin red".into()))
        }
        async fn trash(&self, _: &MessageKey) -> Result<()> {
            self.works
                .then_some(())
                .ok_or(Error::Network("sin red".into()))
        }
        async fn list_mailboxes(&self) -> Result<Vec<Mailbox>> {
            unimplemented!()
        }
        async fn sync(&self, _: Option<&SyncCursor>) -> Result<SyncPage> {
            unimplemented!()
        }
        async fn fetch_original(&self, _: &MessageKey) -> Result<nido_domain::model::Attachment> {
            unimplemented!()
        }
        async fn fetch_message(&self, _: &MessageKey) -> Result<Message> {
            unimplemented!()
        }
        async fn search(&self, _: &str, _: usize) -> Result<Vec<MessageHeader>> {
            unimplemented!()
        }
    }

    impl Mutes for Local {
        fn set_muted(&self, _: &AccountId, _: &str, _: bool) -> Result<()> {
            unimplemented!()
        }
        fn is_muted(&self, _: &AccountId, _: &str) -> Result<bool> {
            unimplemented!()
        }
        fn muted_arrivals(&self, _: &AccountId) -> Result<Vec<MessageKey>> {
            Ok(vec![key()])
        }
        fn settle_muted(&self, key: &MessageKey) -> Result<()> {
            self.calls
                .lock()
                .unwrap()
                .push(format!("settle {}", key.id));
            Ok(())
        }
    }

    impl MessageStore for Local {
        fn mailboxes(&self, _: &AccountId) -> Result<Vec<Mailbox>> {
            Ok(self
                .trash
                .map(|id| Mailbox {
                    id: id.into(),
                    name: id.into(),
                    role: Some(MailboxRole::Trash),
                    color: None,
                })
                .into_iter()
                .collect())
        }
        fn apply_change(&self, _: &MessageKey, change: &Change) -> Result<()> {
            self.calls
                .lock()
                .unwrap()
                .push(format!("change {:?}", change.seen));
            Ok(())
        }
        fn apply_trash(&self, _: &MessageKey, mailbox: &str) -> Result<()> {
            self.calls.lock().unwrap().push(format!("trash {mailbox}"));
            Ok(())
        }
        fn save_account(&self, _: &Account) -> Result<()> {
            unimplemented!()
        }
        fn accounts(&self) -> Result<Vec<Account>> {
            unimplemented!()
        }
        fn save_mailboxes(&self, _: &AccountId, _: &[Mailbox]) -> Result<()> {
            unimplemented!()
        }
        fn apply_page(&self, _: &AccountId, _: &SyncPage) -> Result<()> {
            unimplemented!()
        }
        fn cursor(&self, _: &AccountId) -> Result<Option<SyncCursor>> {
            unimplemented!()
        }
        fn message_ids(&self, _: &AccountId) -> Result<Vec<String>> {
            unimplemented!()
        }
        fn headers(
            &self,
            _: &AccountId,
            _: &str,
            _: usize,
            _: usize,
        ) -> Result<Vec<MessageHeader>> {
            unimplemented!()
        }
        fn threads(
            &self,
            _: &Scope,
            _: &Listing,
            _: usize,
            _: usize,
        ) -> Result<Vec<ThreadSummary>> {
            unimplemented!()
        }
        fn pinned_threads(&self, _: &Scope, _: &Listing) -> Result<Vec<ThreadSummary>> {
            unimplemented!()
        }
        fn set_pinned(&self, _: &AccountId, _: &str, _: bool) -> Result<()> {
            unimplemented!()
        }
        fn unread_count(&self, _: &Scope) -> Result<usize> {
            unimplemented!()
        }
        fn message_count(&self, _: &Scope, _: &Listing) -> Result<usize> {
            unimplemented!()
        }
        fn header(&self, _: &MessageKey) -> Result<Option<MessageHeader>> {
            unimplemented!()
        }
        fn body(&self, _: &MessageKey) -> Result<Option<StoredMessage>> {
            unimplemented!()
        }
        fn body_start(&self, _: &MessageKey, _: usize) -> Result<Option<String>> {
            unimplemented!()
        }
        fn save_body(&self, _: &MessageKey, _: &MessageBody, _: &[AttachmentInfo]) -> Result<bool> {
            unimplemented!()
        }
        fn uncached(
            &self,
            _: &AccountId,
            _: Timestamp,
            _: u64,
            _: usize,
        ) -> Result<Vec<MessageKey>> {
            unimplemented!()
        }
        fn thread(
            &self,
            _: &AccountId,
            _: &str,
            _: Option<MailboxRole>,
        ) -> Result<Vec<MessageHeader>> {
            unimplemented!()
        }
        fn unread_counts(&self, _: &AccountId) -> Result<Vec<(String, usize)>> {
            unimplemented!()
        }
        fn search(&self, _: &AccountId, _: &str, _: usize) -> Result<Vec<MessageHeader>> {
            unimplemented!()
        }
    }

    #[tokio::test]
    async fn a_change_reaches_the_local_copy_only_after_the_server_accepts_it() {
        let change = Change {
            seen: Some(true),
            ..Change::default()
        };
        let local = Local::default();
        modify(&Server { works: true }, &local, &key(), &change)
            .await
            .unwrap();
        assert_eq!(*local.calls.lock().unwrap(), ["change Some(true)"]);

        let local = Local::default();
        let r = modify(&Server { works: false }, &local, &key(), &change).await;
        assert!(matches!(r, Err(Error::Network(_))));
        assert!(local.calls.lock().unwrap().is_empty());
    }

    #[tokio::test]
    async fn trash_goes_to_the_trash_mailbox_of_the_account() {
        let local = Local {
            trash: Some("TRASH"),
            ..Local::default()
        };
        trash(&Server { works: true }, &local, &key())
            .await
            .unwrap();
        assert_eq!(*local.calls.lock().unwrap(), ["trash TRASH"]);

        // No trash mailbox known locally: only the server changes.
        let local = Local::default();
        trash(&Server { works: true }, &local, &key())
            .await
            .unwrap();
        assert!(local.calls.lock().unwrap().is_empty());

        let local = Local {
            trash: Some("TRASH"),
            ..Local::default()
        };
        assert!(
            trash(&Server { works: false }, &local, &key())
                .await
                .is_err()
        );
        assert!(local.calls.lock().unwrap().is_empty());
    }

    #[tokio::test]
    async fn what_arrives_muted_is_dealt_with_only_once_the_server_has_archived_it() {
        let local = Local::default();
        let account = key().account;
        assert!(
            archive_muted(&Server { works: false }, &local, &account)
                .await
                .is_err()
        );
        assert!(local.calls.lock().unwrap().is_empty());
        archive_muted(&Server { works: true }, &local, &account)
            .await
            .unwrap();
        assert_eq!(*local.calls.lock().unwrap(), ["change None", "settle m1"]);
    }
}
