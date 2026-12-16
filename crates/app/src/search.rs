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

/// Searches the local copy and the server and merges both. A message found by both keeps the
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
    let (remote, server_error) = match backend.search(query, limit).await {
        Ok(found) => (found, None),
        Err(e) => (vec![], Some(e)),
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
        Account, Change, Flags, Mailbox, Message, MessageKey, Scope, SyncCursor, SyncPage,
        ThreadSummary,
    };

    fn header(id: &str, date: Option<i64>, seen: bool) -> MessageHeader {
        MessageHeader {
            thread_id: None,
            snippet: None,
            key: MessageKey {
                account: AccountId("a".into()),
                id: id.into(),
            },
            mailboxes: vec![],
            message_id: None,
            references: vec![],
            subject: None,
            from: None,
            to: vec![],
            cc: vec![],
            date,
            flags: Flags {
                seen,
                ..Flags::default()
            },
        }
    }

    struct Server(Result<Vec<MessageHeader>>);
    struct Local(Vec<MessageHeader>);

    impl MailBackend for Server {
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
        fn threads(&self, _: &Scope, _: usize, _: usize) -> Result<Vec<ThreadSummary>> {
            unimplemented!()
        }
        fn pinned_threads(&self, _: &Scope) -> Result<Vec<ThreadSummary>> {
            unimplemented!()
        }
        fn set_pinned(&self, _: &AccountId, _: &str, _: bool) -> Result<()> {
            unimplemented!()
        }
        fn unread_count(&self, _: &Scope) -> Result<usize> {
            unimplemented!()
        }
        fn thread(&self, _: &AccountId, _: &str) -> Result<Vec<MessageHeader>> {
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
        let server = Server(Ok(vec![
            header("x", Some(5), true),
            header("new", Some(9), true),
        ]));
        let r = search(&server, &local, &A(), "hola", 10).await.unwrap();
        let ids: Vec<_> = r.headers.iter().map(|h| h.key.id.as_str()).collect();
        assert_eq!(ids, ["new", "x", "old", "nodate"]);
        assert!(r.headers[1].flags.seen, "the server copy wins");
        assert!(r.server_error.is_none());
        let r = search(&server, &local, &A(), "hola", 2).await.unwrap();
        assert_eq!(r.headers.len(), 2);
    }

    #[tokio::test]
    async fn if_the_server_fails_the_local_matches_stay_with_a_notice() {
        let local = Local(vec![header("x", Some(5), false)]);
        let server = Server(Err(Error::NoSession));
        let r = search(&server, &local, &A(), "hola", 10).await.unwrap();
        assert_eq!(r.headers.len(), 1);
        assert!(matches!(r.server_error, Some(Error::Network(_))));
    }

    #[tokio::test]
    async fn a_blank_query_asks_nobody() {
        let r = search(
            &Server(Err(Error::NoSession)),
            &Local(vec![]),
            &A(),
            "  ",
            10,
        )
        .await
        .unwrap();
        assert!(r.headers.is_empty() && r.server_error.is_none());
    }
}
