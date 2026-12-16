//! Casos de uso: conectar cuenta, sincronizar, leer, enviar. Depende solo de `nido-domain`.

pub mod actions;
pub mod attachments;
pub mod compose;
pub mod prefetch;
pub mod read;
pub mod search;
pub mod sync;

#[cfg(test)]
mod testing;
