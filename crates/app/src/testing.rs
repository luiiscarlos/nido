//! Fakes for the tests of the use cases that read and keep message bodies.

use std::collections::HashMap;
use std::sync::Mutex;
use std::sync::atomic::{AtomicUsize, Ordering};

use nido_domain::error::{Error, Result};
use nido_domain::model::{
    Account, AccountId, Attachment, AttachmentInfo, Change, Flags, Listing, Mailbox, MailboxRole,
    Message, MessageBody, MessageHeader, MessageKey, Scope, StoredMessage, SyncCursor, SyncPage,
    ThreadSummary, Timestamp,
};
use nido_domain::ports::{MailBackend, MessageStore};

pub fn key(id: &str) -> MessageKey {
    MessageKey {
        account: AccountId("a".into()),
        id: id.into(),
    }
}

pub fn header(id: &str) -> MessageHeader {
    MessageHeader {
        verified: false,
        key: key(id),
        mailboxes: vec![],
        message_id: None,
        references: vec![],
        subject: None,
        from: None,
        reply_to: None,
        to: vec![],
        cc: vec![],
        date: Some(1),
        flags: Flags::default(),
        thread_id: None,
        snippet: None,
        size: Some(10),
    }
}

pub fn text(t: &str) -> MessageBody {
    MessageBody {
        text: Some(t.into()),
        html: None,
    }
}

/// Serves the messages it has (with one attachment each) and counts the fetches.
#[derive(Default)]
pub struct Server {
    pub ids: Vec<&'static str>,
    pub down: bool,
    pub fetches: AtomicUsize,
}

impl MailBackend for Server {
    async fn fetch_original(&self, _: &MessageKey) -> Result<nido_domain::model::Attachment> {
        unimplemented!()
    }
    async fn fetch_message(&self, k: &MessageKey) -> Result<Message> {
        self.fetches.fetch_add(1, Ordering::SeqCst);
        if self.down {
            return Err(Error::Network("sin red".into()));
        }
        if !self.ids.contains(&k.id.as_str()) {
            return Err(Error::NotFound);
        }
        Ok(Message {
            header: header(&k.id),
            body: text(&format!("cuerpo de {}", k.id)),
            attachments: vec![Attachment {
                filename: Some("a.txt".into()),
                content_type: "text/plain".into(),
                data: b"datos".to_vec(),
            }],
        })
    }
    async fn list_mailboxes(&self) -> Result<Vec<Mailbox>> {
        unimplemented!()
    }
    async fn sync(&self, _: Option<&SyncCursor>) -> Result<SyncPage> {
        unimplemented!()
    }
    async fn modify(&self, _: &MessageKey, _: &Change) -> Result<()> {
        unimplemented!()
    }
    async fn trash(&self, _: &MessageKey) -> Result<()> {
        unimplemented!()
    }
    async fn search(&self, _: &str, _: usize) -> Result<Vec<MessageHeader>> {
        unimplemented!()
    }
}

/// Keeps bodies of the messages it knows; `uncached` returns `pending`.
#[derive(Default)]
pub struct Local {
    pub known: Vec<&'static str>,
    pub pending: Vec<&'static str>,
    pub bodies: Mutex<HashMap<String, (MessageBody, Vec<AttachmentInfo>)>>,
}

impl MessageStore for Local {
    fn header(&self, k: &MessageKey) -> Result<Option<MessageHeader>> {
        Ok(self.known.contains(&k.id.as_str()).then(|| header(&k.id)))
    }
    fn body(&self, k: &MessageKey) -> Result<Option<StoredMessage>> {
        Ok(self
            .bodies
            .lock()
            .unwrap()
            .get(&k.id)
            .map(|(b, a)| StoredMessage {
                header: header(&k.id),
                body: b.clone(),
                attachments: a.clone(),
            }))
    }
    fn body_start(&self, k: &MessageKey, chars: usize) -> Result<Option<String>> {
        let text = self.body(k)?.and_then(|b| b.body.text);
        Ok(text.map(|t| t.chars().take(chars).collect()))
    }
    fn save_body(&self, k: &MessageKey, b: &MessageBody, a: &[AttachmentInfo]) -> Result<bool> {
        let known = self.known.contains(&k.id.as_str());
        if known {
            self.bodies
                .lock()
                .unwrap()
                .insert(k.id.clone(), (b.clone(), a.to_vec()));
        }
        Ok(known)
    }
    fn uncached(
        &self,
        _: &AccountId,
        _: Timestamp,
        _: u64,
        limit: usize,
    ) -> Result<Vec<MessageKey>> {
        Ok(self.pending.iter().take(limit).map(|i| key(i)).collect())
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
    fn mailboxes(&self, _: &AccountId) -> Result<Vec<Mailbox>> {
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
    fn headers(&self, _: &AccountId, _: &str, _: usize, _: usize) -> Result<Vec<MessageHeader>> {
        unimplemented!()
    }
    fn threads(&self, _: &Scope, _: &Listing, _: usize, _: usize) -> Result<Vec<ThreadSummary>> {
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
    fn thread(&self, _: &AccountId, _: &str, _: Option<MailboxRole>) -> Result<Vec<MessageHeader>> {
        unimplemented!()
    }
    fn unread_counts(&self, _: &AccountId) -> Result<Vec<(String, usize)>> {
        unimplemented!()
    }
    fn apply_change(&self, _: &MessageKey, _: &Change) -> Result<()> {
        unimplemented!()
    }
    fn apply_trash(&self, _: &MessageKey, _: &str) -> Result<()> {
        unimplemented!()
    }
    fn search(&self, _: &AccountId, _: &str, _: usize) -> Result<Vec<MessageHeader>> {
        unimplemented!()
    }
}
