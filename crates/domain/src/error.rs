//! Errores del dominio. Distinguen lo que la UI necesita tratar distinto.
//!
//! Los mensajes **nunca** deben incluir tokens, contraseñas ni contenido de correos.

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("invalid or expired credentials")]
    InvalidCredentials,
    #[error("no saved session for this account; run `nido login`")]
    NoSession,
    #[error("sign-in cancelled, refused or not answered in time")]
    LoginNotCompleted,
    #[error("offline or server unreachable: {0}")]
    Network(String),
    #[error("invalid request or response: {0}")]
    Protocol(String),
    /// El servidor ya no acepta el cursor: hay que sincronizar desde cero.
    #[error("the sync cursor has expired")]
    CursorExpired,
    #[error("not found")]
    NotFound,
    #[error("storage error: {0}")]
    Storage(String),
    #[error("not supported by this provider: {0}")]
    Unsupported(&'static str),
}

pub type Result<T> = std::result::Result<T, Error>;
