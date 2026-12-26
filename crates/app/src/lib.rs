//! Casos de uso: conectar cuenta, sincronizar, leer, enviar. Depende solo de `nido-domain`.

pub mod actions;
pub mod arrivals;
pub mod attachments;
pub mod compose;
pub mod format;
pub mod image;
pub mod logos;
pub mod outbox;
pub mod photos;
pub mod prefetch;
pub mod read;
pub mod search;
pub mod senders;
pub mod signatures;
pub mod spelling;
pub mod sync;
pub mod text;

#[cfg(test)]
mod testing;
