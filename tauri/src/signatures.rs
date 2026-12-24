//! Signatures from the window. Assembly over `nido_app::signatures`.

use base64::{Engine, engine::general_purpose::STANDARD};
use nido_app::text::printable;
use nido_domain::error::Error;
use nido_domain::model::{Signature, SignatureTemplate};
use nido_domain::ports::{SignatureTemplates, Signatures};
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
    /// It has a picture; `signature_image` gives it.
    image: bool,
}

#[derive(Serialize)]
pub struct TemplateDto {
    id: i64,
    name: String,
    /// Clean, with its holes `{{like this}}`.
    html: String,
}

fn template_dto(t: SignatureTemplate) -> TemplateDto {
    TemplateDto {
        id: t.id,
        name: printable(&t.name),
        html: t.html,
    }
}

pub fn templates(store: &Store, account: &str) -> Result<Vec<TemplateDto>, Failure> {
    let account = account_of(store, account)?;
    Ok(store
        .signature_templates(&account.id)?
        .into_iter()
        .map(template_dto)
        .collect())
}

pub fn save_template(store: &Store, account: &str, name: &str, html: &str) -> Result<i64, Failure> {
    let account = account_of(store, account)?;
    Ok(nido_app::signatures::save_template(
        store,
        &account.id,
        name,
        html,
    )?)
}

pub fn delete_template(store: &Store, account: &str, id: i64) -> Result<(), Failure> {
    let account = account_of(store, account)?;
    Ok(store.delete_signature_template(&account.id, id)?)
}

/// The picture as the window shows it: a `data:` address is made of this.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageDto {
    content_type: String,
    data: String,
}

fn dto(s: Signature) -> SignatureDto {
    SignatureDto {
        id: s.id,
        name: printable(&s.name),
        html: s.html,
        default: s.default,
        image: s.image,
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

pub fn image(store: &Store, account: &str, id: i64) -> Result<Option<ImageDto>, Failure> {
    let account = account_of(store, account)?;
    Ok(store.signature_image(&account.id, id)?.map(|i| ImageDto {
        content_type: i.content_type,
        data: STANDARD.encode(i.data),
    }))
}

/// `data`: the file, in base64; `None` takes the picture away.
pub fn set_image(store: &Store, account: &str, id: i64, data: Option<&str>) -> Result<(), Failure> {
    let account = account_of(store, account)?;
    // Before decoding what is too big to be accepted.
    if data.is_some_and(|d| d.len() > nido_app::image::MAX_BYTES / 3 * 4 + 8) {
        return Err("invalidPicture".into());
    }
    let bytes = data
        .map(|d| STANDARD.decode(d).map_err(|_| "invalidPicture"))
        .transpose()?;
    nido_app::signatures::set_image(store, &account.id, id, bytes.as_deref()).map_err(|e| match e {
        Error::Storage(m) if m.starts_with("invalid picture") => "invalidPicture".into(),
        e => unknown(e),
    })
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
