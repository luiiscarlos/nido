//! Signatures from the window. Assembly over `nido_app::signatures`.

use nido_app::text::printable;
use nido_domain::error::Error;
use nido_domain::model::Signature;
use nido_domain::ports::Signatures;
use nido_store::Store;
use serde::Serialize;

use crate::compose::account_of;
use crate::failure::Failure;

#[derive(Serialize)]
pub struct SignatureDto {
    id: i64,
    name: String,
    /// Clean when it was kept: the window opens it in the editor, which only takes what it makes.
    html: String,
    default: bool,
}

fn dto(s: Signature) -> SignatureDto {
    SignatureDto {
        id: s.id,
        name: printable(&s.name),
        html: s.html,
        default: s.default,
    }
}

/// Not found is what the window knows as an unknown signature.
fn unknown(e: Error) -> Failure {
    match e {
        Error::NotFound => "unknownSignature".into(),
        e => e.into(),
    }
}

pub fn list(store: &Store, account: &str) -> Result<Vec<SignatureDto>, Failure> {
    let account = account_of(store, account)?;
    Ok(store
        .signatures(&account.id)?
        .into_iter()
        .map(dto)
        .collect())
}

/// `id`: `None` makes a new one. Returns its id.
pub fn save(
    store: &Store,
    account: &str,
    id: Option<i64>,
    name: &str,
    html: &str,
) -> Result<i64, Failure> {
    let account = account_of(store, account)?;
    nido_app::signatures::save(store, &account.id, id, name, html).map_err(unknown)
}

pub fn delete(store: &Store, account: &str, id: i64) -> Result<(), Failure> {
    let account = account_of(store, account)?;
    Ok(store.delete_signature(&account.id, id)?)
}

pub fn set_default(store: &Store, account: &str, id: Option<i64>) -> Result<(), Failure> {
    let account = account_of(store, account)?;
    store
        .set_default_signature(&account.id, id)
        .map_err(unknown)
}
