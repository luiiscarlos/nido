//! Mail waiting to be sent, from the window. Assembly over `nido_app::outbox`.

use nido_app::outbox::unsure;
use nido_app::text::printable;
use nido_domain::error::Error;
use nido_domain::model::{Account, Address, Held, OutgoingMessage, Queued, Waiting};
use nido_domain::ports::{MailDrafts, MessageStore, Outbox};
use nido_store::Store;
use serde::Serialize;
use tokio::sync::Mutex;

use crate::compose::{OpenDraft, as_form};
use crate::failure::Failure;
use crate::session::{Backend, backend_of};

/// Held while the outbox sends or changes: two deliveries could take the same message.
/// shortcut: one for all the accounts, so a big message holds back the rest. One per account if
/// that is ever noticed.
pub static DELIVERING: Mutex<()> = Mutex::const_new(());

#[derive(Serialize)]
pub struct WaitingDto {
    id: i64,
    /// The address, as the sidebar shows it.
    account: String,
    to: String,
    subject: String,
    /// When it went into the outbox, in Unix seconds.
    date: Option<i64>,
    /// It may have been sent.
    tried: bool,
    held: Option<&'static str>,
}

fn dto(w: &Waiting, accounts: &[Account]) -> WaitingDto {
    let to: Vec<_> = w.to.iter().map(|a: &Address| printable(&a.email)).collect();
    let account = accounts.iter().find(|a| a.id == w.account);
    WaitingDto {
        id: w.id,
        account: account.map(|a| printable(&a.email)).unwrap_or_default(),
        to: to.join(", "),
        subject: printable(&w.subject),
        date: w.date,
        tried: w.delivery.tried,
        held: w.delivery.held.map(|held| match held {
            Held::Rejected => "rejected",
            Held::DraftGone => "draftGone",
            Held::Editing => "editing",
            Held::Undo => "undo",
        }),
    }
}

pub fn list(store: &Store) -> Result<Vec<WaitingDto>, Failure> {
    let accounts = store.accounts()?;
    Ok(store.waiting()?.iter().map(|w| dto(w, &accounts)).collect())
}

#[derive(Serialize)]
pub struct Delivered {
    sent: usize,
    /// The accounts whose mail has to go on waiting, and why.
    waiting: Vec<(String, Failure)>,
}

/// Sends what can be sent, of every account.
pub async fn deliver(store: &Store) -> Result<Delivered, Failure> {
    let _one = DELIVERING.lock().await;
    let mut done = Delivered {
        sent: 0,
        waiting: vec![],
    };
    for account in store.accounts()? {
        let pending = |w: &Waiting| w.account == account.id && w.delivery.held.is_none();
        let before = store.waiting()?.into_iter().filter(pending).count();
        if before == 0 {
            continue;
        }
        let result = match backend_of(store, &account.id.0) {
            Ok(backend) => nido_app::outbox::deliver(&backend, store, &account.id)
                .await
                .map_err(Failure::from),
            Err(e) => Err(e),
        };
        match result {
            Ok(sent) => done.sent += sent,
            Err(e) => {
                // Some may have gone out before it failed.
                let left = store.waiting()?.into_iter().filter(pending).count();
                done.sent += before.saturating_sub(left);
                done.waiting.push((printable(&account.email), e));
            }
        }
    }
    Ok(done)
}

/// What became of a message just written.
#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Fate {
    Sent,
    /// In the outbox, held for a few seconds so that it can be taken back.
    Held {
        id: i64,
    },
    /// In the outbox, and why if it is known.
    Waiting {
        why: Option<Failure>,
    },
    /// The draft it finished is no longer in Gmail. Nothing was sent.
    DraftGone,
    /// `draft`: what is left of it in Gmail.
    Rejected {
        draft: Option<String>,
    },
}

/// `replaces`: the message of the outbox this one is the new version of.
pub async fn send(
    store: &Store,
    backend: &Backend,
    account: &Account,
    message: &OutgoingMessage,
    draft: Option<&str>,
    replaces: Option<i64>,
) -> Result<Fate, Failure> {
    use nido_app::outbox::Outcome;
    let _one = DELIVERING.lock().await;
    let outcome = nido_app::outbox::send(backend, store, &account.id, message, draft).await?;
    if let (Outcome::Sent | Outcome::Waiting(_), Some(old)) = (&outcome, replaces) {
        // It is held, so at worst it stays in sight. Failing now would invite to send it again.
        let _ = store.dequeue(old);
    }
    Ok(match outcome {
        Outcome::Sent => Fate::Sent,
        Outcome::Waiting(why) => Fate::Waiting {
            why: why.map(Failure::from),
        },
        Outcome::DraftGone => Fate::DraftGone,
        Outcome::Rejected { draft } => Fate::Rejected { draft },
    })
}

/// Keeps a message in the outbox, held, until the window releases it or takes it back.
/// `replaces`: as in `send`.
pub async fn hold(
    store: &Store,
    account: &Account,
    message: &OutgoingMessage,
    draft: Option<&str>,
    replaces: Option<i64>,
) -> Result<Fate, Failure> {
    let _one = DELIVERING.lock().await;
    let id = nido_app::outbox::hold(store, &account.id, message, draft)?;
    if let Some(old) = replaces {
        // Held as well, so at worst it stays in sight.
        let _ = store.dequeue(old);
    }
    Ok(Fate::Held { id })
}

/// Lets a message that was held go out with the next delivery.
pub async fn release(store: &Store, id: i64) -> Result<(), Failure> {
    let _one = DELIVERING.lock().await;
    nido_app::outbox::release(store, id).map_err(gone)
}

fn gone(e: Error) -> Failure {
    match e {
        Error::NotFound => "notInOutbox".into(),
        e => e.into(),
    }
}

/// A message that can be changed or dropped without risk.
fn settled(store: &Store, id: i64) -> Result<Queued, Failure> {
    let item = store.queued(id)?.ok_or("notInOutbox")?;
    if unsure(&item.delivery) {
        return Err("maybeSent".into());
    }
    Ok(item)
}

/// Takes a message to write it again. It stays, held, until it is sent, kept in Gmail or dropped.
pub async fn edit(store: &Store, id: i64) -> Result<OpenDraft, Failure> {
    let _one = DELIVERING.lock().await;
    let item = settled(store, id)?;
    let account = account_of(store, id)?;
    let mut delivery = item.delivery;
    if delivery.held == Some(Held::DraftGone) {
        delivery = Default::default();
    }
    delivery.held = Some(Held::Editing);
    store.set_delivery(id, &delivery)?;
    Ok(as_form(delivery.draft, account, item.message))
}

/// Takes a message out for good. `draft`: its draft in Gmail goes too, if it can be reached.
pub async fn discard(store: &Store, id: i64, draft: bool) -> Result<(), Failure> {
    let _one = DELIVERING.lock().await;
    let item = settled(store, id)?;
    let account = account_of(store, id)?;
    store.dequeue(id)?;
    if let (true, Some(draft)) = (draft, item.delivery.draft) {
        // Best effort: what matters is that it is not sent.
        if let Ok(backend) = backend_of(store, &account) {
            let _ = backend.delete_draft(&draft).await;
        }
    }
    Ok(())
}

fn account_of(store: &Store, id: i64) -> Result<String, Failure> {
    let waiting = store.waiting()?.into_iter().find(|w| w.id == id);
    Ok(waiting.ok_or("notInOutbox")?.account.0)
}

#[cfg(test)]
mod tests {
    use super::Fate;

    #[test]
    fn the_window_knows_what_became_of_it() {
        let json = |s: &Fate| serde_json::to_string(s).unwrap();
        assert_eq!(json(&Fate::DraftGone), r#"{"kind":"draftGone"}"#);
        assert_eq!(json(&Fate::Held { id: 7 }), r#"{"kind":"held","id":7}"#);
        assert_eq!(
            json(&Fate::Waiting { why: None }),
            r#"{"kind":"waiting","why":null}"#
        );
    }
}
