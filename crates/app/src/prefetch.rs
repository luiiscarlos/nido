//! Keeps the bodies of recent messages, so they open and search without network.

use nido_domain::error::{Error, Result};
use nido_domain::model::{AccountId, AttachmentInfo, Timestamp};
use nido_domain::ports::{MailBackend, MessageStore};

#[derive(Debug, Default, PartialEq, Eq)]
pub struct PrefetchReport {
    pub fetched: usize,
    /// Messages that could not be kept (deleted meanwhile, unreadable, too big); they are tried
    /// again on the next run, so many of them leave less room for the rest.
    pub failed: usize,
}

/// Downloads and keeps up to `limit` bodies of messages newer than `since` and of at most
/// `max_size` bytes, newest first. The cap on size avoids downloading big attachments in advance.
/// A network or session error stops it (the rest would fail too); a message that cannot be read
/// does not.
pub async fn prefetch<B, S>(
    backend: &B,
    store: &S,
    account: &AccountId,
    since: Timestamp,
    max_size: u64,
    limit: usize,
) -> Result<PrefetchReport>
where
    B: MailBackend + Sync,
    S: MessageStore + Sync,
{
    let mut report = PrefetchReport::default();
    for key in store.uncached(account, since, max_size, limit)? {
        match backend.fetch_message(&key).await {
            Ok(message) => {
                let attachments: Vec<AttachmentInfo> =
                    message.attachments.iter().map(Into::into).collect();
                if store.save_body(&key, &message.body, &attachments)? {
                    report.fetched += 1;
                } else {
                    report.failed += 1;
                }
            }
            Err(Error::NotFound | Error::Protocol(_)) => report.failed += 1,
            Err(e) => return Err(e),
        }
    }
    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::{Local, Server, key};
    use std::sync::atomic::Ordering;

    fn account() -> AccountId {
        AccountId("a".into())
    }

    #[tokio::test]
    async fn it_keeps_what_it_can_and_counts_what_it_cannot() {
        let server = Server {
            ids: vec!["m1", "m3"],
            ..Server::default()
        };
        let local = Local {
            known: vec!["m1", "m2", "m3"],
            pending: vec!["m1", "m2", "m3"],
            ..Local::default()
        };
        let r = prefetch(&server, &local, &account(), 0, 1000, 10)
            .await
            .unwrap();
        assert_eq!(
            r,
            PrefetchReport {
                fetched: 2,
                failed: 1
            }
        );
        assert!(local.body(&key("m1")).unwrap().is_some());
        assert!(local.body(&key("m2")).unwrap().is_none());
    }

    #[tokio::test]
    async fn what_the_store_refuses_to_keep_is_not_counted_as_kept() {
        let server = Server {
            ids: vec!["m1"],
            ..Server::default()
        };
        let local = Local {
            pending: vec!["m1"],
            ..Local::default()
        };
        let r = prefetch(&server, &local, &account(), 0, 1000, 10)
            .await
            .unwrap();
        assert_eq!(
            r,
            PrefetchReport {
                fetched: 0,
                failed: 1
            }
        );
    }

    #[tokio::test]
    async fn the_limit_bounds_the_downloads() {
        let server = Server {
            ids: vec!["m1", "m2", "m3"],
            ..Server::default()
        };
        let local = Local {
            known: vec!["m1", "m2", "m3"],
            pending: vec!["m1", "m2", "m3"],
            ..Local::default()
        };
        prefetch(&server, &local, &account(), 0, 1000, 2)
            .await
            .unwrap();
        assert_eq!(server.fetches.load(Ordering::SeqCst), 2);
    }

    #[tokio::test]
    async fn a_network_error_stops_it() {
        let server = Server {
            ids: vec!["m1", "m2"],
            down: true,
            ..Server::default()
        };
        let local = Local {
            known: vec!["m1", "m2"],
            pending: vec!["m1", "m2"],
            ..Local::default()
        };
        let r = prefetch(&server, &local, &account(), 0, 1000, 10).await;
        assert!(matches!(r, Err(Error::Network(_))));
        assert_eq!(server.fetches.load(Ordering::SeqCst), 1);
    }
}
