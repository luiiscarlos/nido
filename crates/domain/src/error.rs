//! Errores del dominio. Distinguen lo que la UI necesita tratar distinto.
//!
//! Los mensajes **nunca** deben incluir tokens, contraseñas ni contenido de correos.

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("credenciales inválidas o caducadas")]
    InvalidCredentials,
    #[error("no hay sesión guardada para esta cuenta; ejecuta `nido login`")]
    NoSession,
    #[error("inicio de sesión cancelado, sin permisos o sin respuesta a tiempo")]
    LoginNotCompleted,
    #[error("sin conexión o servidor inaccesible: {0}")]
    Network(String),
    #[error("respuesta inesperada del servidor: {0}")]
    Protocol(String),
    /// El servidor ya no acepta el cursor: hay que sincronizar desde cero.
    #[error("el punto de sincronización ha caducado")]
    CursorExpired,
    #[error("no encontrado")]
    NotFound,
    #[error("error de almacenamiento: {0}")]
    Storage(String),
    #[error("operación no soportada por este proveedor: {0}")]
    Unsupported(&'static str),
}

pub type Result<T> = std::result::Result<T, Error>;
