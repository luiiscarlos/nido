//! Search across the local copy (instant, offline) and the server (also bodies and attachments).

use std::collections::HashMap;

use nido_domain::error::{Error, Result};
use nido_domain::model::{AccountId, MessageHeader};
use nido_domain::ports::{MailBackend, MessageStore};

#[derive(Debug)]
pub struct SearchResults {
    /// Local and server matches together, newest first, without repeats.
    pub headers: Vec<MessageHeader>,
    /// Why the server could not be asked (offline, session expired...). The local matches are
    /// still in `headers`, so a UI shows them and a notice instead of failing the search.
    pub server_error: Option<Error>,
}

/// When the server is asked, besides the local copy.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Server {
    /// Never: offline search, instant and with no cost on the server's quota.
    Never,
    /// Always, to also find what is not kept locally (old messages, attachments' text).
    Always,
    /// Only if the local copy finds fewer than this many.
    IfFewerThan(usize),
}

/// Searches the local copy (subject, people and the bodies kept) and, as `server` says, the server,
/// and merges both. A message found by both keeps the
/// server's version, which is newer. Only a local failure fails the search.
///
/// A UI that wants results as soon as possible calls `MessageStore::search` first and this
/// function afterwards, replacing the list.
pub async fn search<B, S>(
    backend: &B,
    store: &S,
    account: &AccountId,
    query: &str,
    limit: usize,
    server: Server,
) -> Result<SearchResults>
where
    B: MailBackend + Sync,
    S: MessageStore + Sync,
{
    if query.trim().is_empty() {
        return Ok(SearchResults {
            headers: vec![],
            server_error: None,
        });
    }
    let local = store.search(account, query, limit)?;
    let ask = match server {
        Server::Never => false,
        Server::Always => true,
        Server::IfFewerThan(n) => local.len() < n,
    };
    let (remote, server_error) = if ask {
        match backend.search(query, limit).await {
            Ok(found) => (found, None),
            Err(e) => (vec![], Some(e)),
        }
    } else {
        (vec![], None)
    };
    let mut merged: HashMap<String, MessageHeader> = HashMap::new();
    for h in local.into_iter().chain(remote) {
        merged.insert(h.key.id.clone(), h);
    }
    let mut headers: Vec<_> = merged.into_values().collect();
    // Newest first; messages without a date go last.
    headers.sort_by(|a, b| b.date.cmp(&a.date).then_with(|| a.key.id.cmp(&b.key.id)));
    headers.truncate(limit);
    Ok(SearchResults {
        headers,
        server_error,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use nido_domain::model::{
        Account, AttachmentInfo, Change, Flags, Listing, Mailbox, MailboxRole, Message,
        MessageBody, MessageKey, Scope, StoredMessage, SyncCursor, SyncPage, ThreadSummary,
        Timestamp,
    };

    fn header(id: &str, date: Option<i64>, seen: bool) -> MessageHeader {
        MessageHeader {
            verified: false,
            thread_id: None,
            snippet: None,
            size: None,
            key: MessageKey {
                account: AccountId("a".into()),
                id: id.into(),
            },
            mailboxes: vec![],
            message_id: None,
            references: vec![],
            subject: None,
            from: None,
            reply_to: None,
            to: vec![],
            cc: vec![],
            date,
            flags: Flags {
                seen,
                ..Flags::default()
            },
        }
    }

    struct Remote(Result<Vec<MessageHeader>>);
    struct Local(Vec<MessageHeader>);

    impl MailBackend for Remote {
        async fn search(&self, _: &str, _: usize) -> Result<Vec<MessageHeader>> {
            match &self.0 {
                Ok(v) => Ok(v.clone()),
                Err(_) => Err(Error::Network("sin red".into())),
            }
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
        async fn modify(&self, _: &MessageKey, _: &Change) -> Result<()> {
            unimplemented!()
        }
        async fn trash(&self, _: &MessageKey) -> Result<()> {
            unimplemented!()
        }
    }

    impl MessageStore for Local {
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
        fn apply_change(&self, _: &MessageKey, _: &Change) -> Result<()> {
            unimplemented!()
        }
        fn apply_trash(&self, _: &MessageKey, _: &str) -> Result<()> {
            unimplemented!()
        }
        fn search(&self, _: &AccountId, _: &str, _: usize) -> Result<Vec<MessageHeader>> {
            Ok(self.0.clone())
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
    }

    const A: fn() -> AccountId = || AccountId("a".into());

    #[tokio::test]
    async fn merges_without_repeats_newest_first_and_prefers_the_server_copy() {
        let local = Local(vec![
            header("x", Some(5), false),
            header("old", Some(1), true),
            header("nodate", None, true),
        ]);
        let server = Remote(Ok(vec![
            header("x", Some(5), true),
            header("new", Some(9), true),
        ]));
        let r = search(&server, &local, &A(), "hola", 10, Server::Always)
            .await
            .unwrap();
        let ids: Vec<_> = r.headers.iter().map(|h| h.key.id.as_str()).collect();
        assert_eq!(ids, ["new", "x", "old", "nodate"]);
        assert!(r.headers[1].flags.seen, "the server copy wins");
        assert!(r.server_error.is_none());
        let r = search(&server, &local, &A(), "hola", 2, Server::Always)
            .await
            .unwrap();
        assert_eq!(r.headers.len(), 2);
    }

    #[tokio::test]
    async fn if_the_server_fails_the_local_matches_stay_with_a_notice() {
        let local = Local(vec![header("x", Some(5), false)]);
        let server = Remote(Err(Error::NoSession));
        let r = search(&server, &local, &A(), "hola", 10, Server::Always)
            .await
            .unwrap();
        assert_eq!(r.headers.len(), 1);
        assert!(matches!(r.server_error, Some(Error::Network(_))));
    }

    #[tokio::test]
    async fn the_server_is_asked_only_when_the_policy_says_so() {
        let local = Local(vec![
            header("x", Some(5), false),
            header("y", Some(4), false),
        ]);
        let down = Remote(Err(Error::NoSession));
        // `server_error` shows whether the server was asked at all.
        let asked = |r: SearchResults| r.server_error.is_some();
        assert!(!asked(
            search(&down, &local, &A(), "hola", 10, Server::Never)
                .await
                .unwrap()
        ));
        assert!(asked(
            search(&down, &local, &A(), "hola", 10, Server::Always)
                .await
                .unwrap()
        ));
        assert!(!asked(
            search(&down, &local, &A(), "hola", 10, Server::IfFewerThan(2))
                .await
                .unwrap()
        ));
        assert!(asked(
            search(&down, &local, &A(), "hola", 10, Server::IfFewerThan(3))
                .await
                .unwrap()
        ));
    }

    #[tokio::test]
    async fn a_blank_query_asks_nobody() {
        let r = search(
            &Remote(Err(Error::NoSession)),
            &Local(vec![]),
            &A(),
            "  ",
            10,
            Server::Always,
        )
        .await
        .unwrap();
        assert!(r.headers.is_empty() && r.server_error.is_none());
    }
}
