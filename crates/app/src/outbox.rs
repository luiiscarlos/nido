//! Sends the mail of the outbox: once each, and none lost.

use nido_domain::error::{Error, Result};
use nido_domain::model::{AccountId, Delivery, Held, OutgoingMessage};
use nido_domain::ports::{MailDrafts, Outbox};

/// Sends what the account has waiting, oldest first, and returns how many went out. An error means
/// the rest has to wait (no connection, signed out): try again later. Never two at once for the
/// same account: both could take the same message.
///
/// A message goes out from a draft, which the provider deletes as it sends it, so trying again
/// after a lost answer cannot send it twice. If the draft is gone it is held: it may have been
/// sent, or deleted elsewhere, and only the person can tell.
pub async fn deliver<B, S>(backend: &B, store: &S, account: &AccountId) -> Result<usize>
where
    B: MailDrafts + Sync,
    S: Outbox + Sync,
{
    let mut sent = 0;
    let mut last = 0;
    while let Some(item) = store.next_queued(account, last)? {
        last = item.id;
        let mut delivery = item.delivery;
        let draft = match delivery.draft.clone() {
            Some(draft) => draft,
            None => match backend.save_draft(None, &item.message).await {
                Ok(draft) => {
                    delivery.draft = Some(draft.clone());
                    draft
                }
                Err(e) if waits(&e) => return Err(e),
                Err(_) => {
                    delivery.held = Some(Held::Rejected);
                    store.set_delivery(item.id, &delivery)?;
                    continue;
                }
            },
        };
        // Written down before asking: if the app closes now, the next try knows.
        let tried = std::mem::replace(&mut delivery.tried, true);
        store.set_delivery(item.id, &delivery)?;
        let Err(e) = backend.send_draft(&draft, &item.message).await else {
            store.dequeue(item.id)?;
            sent += 1;
            continue;
        };
        if !matches!(e, Error::Network(_)) {
            // A plain no: this try did not send it. An earlier one may have.
            delivery.tried = tried;
            delivery.held = match e {
                Error::NotFound => Some(Held::DraftGone),
                _ if waits(&e) => None,
                _ => Some(Held::Rejected),
            };
            store.set_delivery(item.id, &delivery)?;
        }
        if waits(&e) {
            return Err(e);
        }
    }
    Ok(sent)
}

/// How a message just written ended up.
#[derive(Debug)]
pub enum Outcome {
    Sent,
    /// It stays in the outbox, and why if it is known.
    Waiting(Option<Error>),
    /// Not sent, and not in the outbox either: the draft it finished is gone.
    DraftGone,
    /// Not taken by the provider, and not in the outbox either. `draft`: what is left of it there.
    Rejected {
        draft: Option<String>,
    },
}

/// Sends a message through the outbox, so that closing or losing the connection halfway does not
/// lose it. `draft`: the provider's draft it finishes. Not at once with another `deliver`.
pub async fn send<B, S>(
    backend: &B,
    store: &S,
    account: &AccountId,
    message: &OutgoingMessage,
    draft: Option<&str>,
) -> Result<Outcome>
where
    B: MailDrafts + Sync,
    S: Outbox + Sync,
{
    let id = store.enqueue(account, message, draft)?;
    let why = deliver(backend, store, account).await.err();
    // From here on it may have been sent: never an error, which would invite to send it again.
    let item = match store.queued(id) {
        Ok(Some(item)) => item,
        Ok(None) => return Ok(Outcome::Sent),
        Err(e) => return Ok(Outcome::Waiting(Some(e))),
    };
    let Some(held) = item.delivery.held else {
        return Ok(Outcome::Waiting(why));
    };
    // Who wrote it is still there to put it right.
    if let Err(e) = store.dequeue(id) {
        return Ok(Outcome::Waiting(Some(e)));
    }
    Ok(match held {
        Held::DraftGone => Outcome::DraftGone,
        Held::Rejected | Held::Editing | Held::Undo => Outcome::Rejected {
            draft: item.delivery.draft,
        },
    })
}

/// Puts a message in the outbox held, so that it can be taken back until `release` lets it go.
/// Not at once with another `deliver`.
pub fn hold<S: Outbox>(
    store: &S,
    account: &AccountId,
    message: &OutgoingMessage,
    draft: Option<&str>,
) -> Result<i64> {
    let id = store.enqueue(account, message, draft)?;
    let held = Delivery {
        draft: draft.map(Into::into),
        held: Some(Held::Undo),
        ..Delivery::default()
    };
    if let Err(e) = store.set_delivery(id, &held) {
        // Not held, the next delivery would send it behind the back of whoever sees the error.
        let _ = store.dequeue(id);
        return Err(e);
    }
    Ok(id)
}

/// Lets a held message be tried again. If its draft is gone it goes out from a new one: only when
/// the person has said so.
pub fn release(store: &impl Outbox, id: i64) -> Result<()> {
    let mut delivery = store.queued(id)?.ok_or(Error::NotFound)?.delivery;
    if delivery.held == Some(Held::DraftGone) {
        delivery = Delivery::default();
    }
    delivery.held = None;
    store.set_delivery(id, &delivery)
}

/// It may have been sent and the next try will tell: until then it cannot be changed nor dropped.
pub fn unsure(delivery: &Delivery) -> bool {
    delivery.tried && delivery.held.is_none()
}

/// Failures that are not about the message.
fn waits(e: &Error) -> bool {
    matches!(
        e,
        Error::Network(_) | Error::InvalidCredentials | Error::NoSession | Error::Storage(_)
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use nido_domain::model::{Address, MessageBody, MessageKey, Queued, Waiting};
    use std::collections::BTreeSet;
    use std::sync::Mutex;

    /// What goes wrong in the next request.
    #[derive(Clone, Copy, Debug, PartialEq)]
    enum Fault {
        Offline,
        /// Done, but the answer never arrives.
        AnswerLost,
        SignedOut,
        Refused,
    }

    #[derive(Default)]
    struct Server {
        faults: Mutex<Vec<Option<Fault>>>,
        drafts: Mutex<BTreeSet<String>>,
        made: Mutex<usize>,
        sent: Mutex<Vec<String>>,
    }

    impl Server {
        fn failing(faults: &[Option<Fault>]) -> Self {
            Self {
                faults: Mutex::new(faults.iter().rev().copied().collect()),
                ..Self::default()
            }
        }
        fn answer<T>(&self, job: impl FnOnce() -> Result<T>) -> Result<T> {
            let offline = || Error::Network("offline".into());
            match self.faults.lock().unwrap().pop().flatten() {
                None => job(),
                Some(Fault::Offline) => Err(offline()),
                Some(Fault::AnswerLost) => job().and_then(|_| Err(offline())),
                Some(Fault::SignedOut) => Err(Error::InvalidCredentials),
                Some(Fault::Refused) => Err(Error::Protocol("refused".into())),
            }
        }
        fn sent(&self) -> Vec<String> {
            self.sent.lock().unwrap().clone()
        }
    }

    impl MailDrafts for Server {
        async fn save_draft(&self, id: Option<&str>, _: &OutgoingMessage) -> Result<String> {
            assert_eq!(id, None);
            self.answer(|| {
                let mut made = self.made.lock().unwrap();
                *made += 1;
                self.drafts.lock().unwrap().insert(format!("d{made}"));
                Ok(format!("d{made}"))
            })
        }
        async fn send_draft(&self, id: &str, m: &OutgoingMessage) -> Result<()> {
            self.answer(|| {
                if !self.drafts.lock().unwrap().remove(id) {
                    return Err(Error::NotFound);
                }
                self.sent.lock().unwrap().push(m.subject.clone());
                Ok(())
            })
        }
        async fn delete_draft(&self, _: &str) -> Result<()> {
            unimplemented!()
        }
        async fn open_draft(&self, _: &MessageKey) -> Result<(String, OutgoingMessage)> {
            unimplemented!()
        }
    }

    #[derive(Default)]
    struct Local(Mutex<Vec<Queued>>);

    impl Outbox for Local {
        fn enqueue(&self, _: &AccountId, m: &OutgoingMessage, draft: Option<&str>) -> Result<i64> {
            let mut items = self.0.lock().unwrap();
            let id = items.len() as i64 + 1;
            items.push(Queued {
                id,
                message: m.clone(),
                delivery: Delivery {
                    draft: draft.map(Into::into),
                    ..Delivery::default()
                },
            });
            Ok(id)
        }
        fn next_queued(&self, _: &AccountId, after: i64) -> Result<Option<Queued>> {
            let items = self.0.lock().unwrap();
            let next = |i: &&Queued| i.id > after && i.delivery.held.is_none();
            Ok(items.iter().find(next).cloned())
        }
        fn queued(&self, id: i64) -> Result<Option<Queued>> {
            Ok(self.0.lock().unwrap().iter().find(|i| i.id == id).cloned())
        }
        fn waiting(&self) -> Result<Vec<Waiting>> {
            unimplemented!()
        }
        fn set_delivery(&self, id: i64, delivery: &Delivery) -> Result<()> {
            let mut items = self.0.lock().unwrap();
            items.iter_mut().find(|i| i.id == id).unwrap().delivery = delivery.clone();
            Ok(())
        }
        fn dequeue(&self, id: i64) -> Result<()> {
            self.0.lock().unwrap().retain(|i| i.id != id);
            Ok(())
        }
    }

    impl Local {
        fn with(subjects: &[&str], draft: Option<&str>) -> Self {
            let local = Self::default();
            for subject in subjects {
                local.enqueue(&account(), &message(subject), draft).unwrap();
            }
            local
        }
        fn left(&self) -> Vec<(String, Delivery)> {
            let items = self.0.lock().unwrap();
            let left = |i: &Queued| (i.message.subject.clone(), i.delivery.clone());
            items.iter().map(left).collect()
        }
    }

    fn account() -> AccountId {
        AccountId("a".into())
    }

    fn message(subject: &str) -> OutgoingMessage {
        let me = Address {
            name: None,
            email: "a@example.com".into(),
        };
        OutgoingMessage {
            from: me.clone(),
            to: vec![me],
            cc: vec![],
            bcc: vec![],
            reply_to: vec![],
            subject: subject.into(),
            body: MessageBody::default(),
            in_reply_to: None,
            references: vec![],
            thread_id: None,
            attachments: vec![],
        }
    }

    #[tokio::test]
    async fn offline_it_waits_and_then_all_go_out_in_order() {
        let server = Server::failing(&[Some(Fault::Offline)]);
        let local = Local::with(&["one", "two"], None);
        let r = deliver(&server, &local, &account()).await;
        assert!(matches!(r, Err(Error::Network(_))));
        assert_eq!(local.left().len(), 2);
        assert_eq!(deliver(&server, &local, &account()).await.unwrap(), 2);
        assert_eq!(server.sent(), ["one", "two"]);
        assert!(local.left().is_empty());
    }

    #[tokio::test]
    async fn a_held_message_goes_out_only_once_released() {
        let server = Server::default();
        let local = Local::default();
        let id = hold(&local, &account(), &message("one"), Some("d1")).unwrap();
        assert_eq!(deliver(&server, &local, &account()).await.unwrap(), 0);
        assert!(server.sent().is_empty());
        let (_, held) = local.left().remove(0);
        assert_eq!(
            (held.draft.as_deref(), held.held),
            (Some("d1"), Some(Held::Undo))
        );
        release(&local, id).unwrap();
        server.drafts.lock().unwrap().insert("d1".into());
        assert_eq!(deliver(&server, &local, &account()).await.unwrap(), 1);
        assert_eq!(server.sent(), ["one"]);
    }

    #[tokio::test]
    async fn a_lost_answer_never_sends_it_twice() {
        // Lost when making the draft (one is left over), when the sending never got there, and when
        // it did: then it may have been sent, and it is held.
        for (faults, drafts_left, held) in [
            (vec![Some(Fault::AnswerLost)], 1, false),
            (vec![None, Some(Fault::Offline)], 0, false),
            (vec![None, Some(Fault::AnswerLost)], 0, true),
            (
                vec![None, Some(Fault::AnswerLost), Some(Fault::SignedOut)],
                0,
                true,
            ),
        ] {
            let server = Server::failing(&faults);
            let local = Local::with(&["one"], None);
            while deliver(&server, &local, &account()).await.is_err() {}
            assert_eq!(server.sent(), ["one"]);
            assert_eq!(server.drafts.lock().unwrap().len(), drafts_left);
            let expected = Delivery {
                draft: Some("d1".into()),
                tried: true,
                held: Some(Held::DraftGone),
            };
            let left: Vec<_> = local.left().into_iter().map(|(_, d)| d).collect();
            assert_eq!(left, if held { vec![expected] } else { vec![] });
        }
    }

    #[tokio::test]
    async fn a_draft_deleted_after_a_failed_try_is_not_taken_for_sent() {
        let server = Server::failing(&[None, Some(Fault::Offline)]);
        let local = Local::with(&["one"], None);
        assert!(deliver(&server, &local, &account()).await.is_err());
        server.drafts.lock().unwrap().clear();
        assert_eq!(deliver(&server, &local, &account()).await.unwrap(), 0);
        assert!(server.sent().is_empty());
        assert_eq!(local.left()[0].1.held, Some(Held::DraftGone));
    }

    #[tokio::test]
    async fn a_draft_deleted_elsewhere_is_not_taken_for_sent() {
        let server = Server::default();
        let local = Local::with(&["one"], Some("gone"));
        assert_eq!(deliver(&server, &local, &account()).await.unwrap(), 0);
        let (_, delivery) = &local.left()[0];
        assert_eq!(delivery.held, Some(Held::DraftGone));
        assert!(!delivery.tried && server.sent().is_empty());
    }

    #[tokio::test]
    async fn a_refused_message_is_held_and_does_not_stop_the_others() {
        for faults in [vec![Some(Fault::Refused)], vec![None, Some(Fault::Refused)]] {
            let server = Server::failing(&faults);
            let local = Local::with(&["bad", "good"], None);
            assert_eq!(deliver(&server, &local, &account()).await.unwrap(), 1);
            assert_eq!(server.sent(), ["good"]);
            let left = local.left();
            assert_eq!((left.len(), left[0].0.as_str()), (1, "bad"));
            assert_eq!(left[0].1.held, Some(Held::Rejected));
            assert!(!left[0].1.tried);
        }
    }

    #[tokio::test]
    async fn what_is_written_goes_out_waits_or_comes_back() {
        let (gone, lost) = (Some("gone"), vec![None, Some(Fault::AnswerLost)]);
        type Check = fn(&Outcome) -> bool;
        let cases: [(_, _, Check, usize); 5] = [
            (vec![], None, |o| matches!(o, Outcome::Sent), 0),
            (
                vec![Some(Fault::Offline)],
                None,
                |o| matches!(o, Outcome::Waiting(Some(Error::Network(_)))),
                1,
            ),
            (lost, None, |o| matches!(o, Outcome::Waiting(Some(_))), 1),
            (vec![], gone, |o| matches!(o, Outcome::DraftGone), 0),
            (
                vec![None, Some(Fault::Refused)],
                None,
                |o| matches!(o, Outcome::Rejected { draft: Some(d) } if d == "d1"),
                0,
            ),
        ];
        for (faults, draft, expected, left) in cases {
            let (server, local) = (Server::failing(&faults), Local::default());
            let outcome = send(&server, &local, &account(), &message("one"), draft)
                .await
                .unwrap();
            assert!(expected(&outcome), "{faults:?} {outcome:?}");
            assert_eq!(local.left().len(), left);
        }
    }

    #[tokio::test]
    async fn a_held_message_goes_out_again_only_when_released() {
        let server = Server::default();
        let local = Local::with(&["one"], Some("gone"));
        assert_eq!(deliver(&server, &local, &account()).await.unwrap(), 0);
        assert_eq!(deliver(&server, &local, &account()).await.unwrap(), 0);
        release(&local, 1).unwrap();
        assert_eq!(deliver(&server, &local, &account()).await.unwrap(), 1);
        assert_eq!(server.sent(), ["one"]);
        assert!(matches!(release(&local, 1), Err(Error::NotFound)));
    }

    #[tokio::test]
    async fn signed_out_everything_waits() {
        let server = Server::failing(&[None, Some(Fault::SignedOut)]);
        let local = Local::with(&["one", "two"], None);
        let r = deliver(&server, &local, &account()).await;
        assert!(matches!(r, Err(Error::InvalidCredentials)));
        let left = local.left();
        assert_eq!(left.len(), 2);
        assert!(left.iter().all(|(_, d)| !d.tried && d.held.is_none()));
    }
}
