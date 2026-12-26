//! The photos of the contacts: brought while the person wants them, deleted when they do not.

use std::sync::atomic::{AtomicBool, Ordering};

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use nido_domain::error::Error;
use nido_domain::model::MessageHeader;
use nido_domain::ports::{MessageStore, PhotoStore};
use nido_revocation::Authority;
use nido_store::Store;

use crate::failure::Failure;
use crate::session::{Backend, backend_of, now};

/// Whether they are wanted. Turned off while they are being brought, none is kept.
static WANTED: AtomicBool = AtomicBool::new(false);

/// The photo of who sent a message, as a `data:` address for the window. Only if the mail server
/// confirmed the sender: a false message must not carry the face of a contact.
pub fn photo_of(store: &impl PhotoStore, h: &MessageHeader) -> Result<Option<String>, Failure> {
    let Some(from) = h.from.as_ref().filter(|_| h.verified) else {
        return Ok(None);
    };
    let photo = store.photo(&h.key.account, &from.email)?;
    Ok(photo.map(|p| format!("data:{};base64,{}", p.content_type, STANDARD.encode(p.data))))
}

/// Brings the photos of every account and checks the logos, or deletes the photos. Returns the accounts that did not give
/// permission.
pub async fn show(store: &Store, on: bool) -> Result<Vec<String>, Failure> {
    WANTED.store(on, Ordering::SeqCst);
    if !on {
        store.remove_photos()?;
        return Ok(vec![]);
    }
    // Without a connection, the logos last what is left of their week.
    let _ = nido_app::logos::refresh(&Authority::default(), store, now()).await;
    let mut refused = vec![];
    let mut failed = None;
    for account in store.accounts()? {
        // One account that fails does not leave the others without theirs.
        let Ok(Backend::Gmail(backend)) = backend_of(store, &account.id.0) else {
            continue;
        };
        match nido_app::photos::refresh(&*backend, store, &account.id).await {
            Err(Error::Unsupported(_)) => refused.push(account.email),
            Err(e) => failed = Some(e),
            Ok(()) => {}
        }
    }
    if !WANTED.load(Ordering::SeqCst) {
        store.remove_photos()?;
    }
    match failed {
        Some(e) if refused.is_empty() => Err(e.into()),
        _ => Ok(refused),
    }
}
