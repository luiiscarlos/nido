//! Refresh tokens en el almacén de credenciales del sistema.

use keyring::{Entry, Error as KeyringError};
use nido_domain::error::{Error, Result};
use nido_domain::model::{AccountId, Secret};
use nido_domain::ports::TokenStore;

const SERVICE: &str = "nido";

pub struct KeyringTokenStore;

fn entry(account: &AccountId) -> Result<Entry> {
    Entry::new(SERVICE, &account.0).map_err(storage_error)
}

/// No copia el error original: algunas variantes llevan dentro los bytes del secreto.
fn storage_error(e: KeyringError) -> Error {
    Error::Storage(
        match e {
            KeyringError::NoStorageAccess(_) => "almacén de credenciales bloqueado o sin acceso",
            KeyringError::NoDefaultStore => "no hay almacén de credenciales en este sistema",
            KeyringError::TooLong(..) => "el token no cabe en el almacén de credenciales",
            _ => "fallo del almacén de credenciales",
        }
        .into(),
    )
}

/// Clave de la base de datos local: 256 bits aleatorios en hexadecimal, creada en el primer
/// arranque y guardada en el almacén del sistema. Si se pierde, la base es irrecuperable.
pub fn database_key() -> Result<Secret> {
    let entry = Entry::new(SERVICE, "database-key").map_err(storage_error)?;
    match entry.get_password() {
        Ok(key) => return Ok(Secret::new(key)),
        Err(KeyringError::NoEntry) => {}
        Err(e) => return Err(storage_error(e)),
    }
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes)
        .map_err(|_| Error::Storage("sin fuente de aleatoriedad del sistema".into()))?;
    let key: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
    entry.set_password(&key).map_err(storage_error)?;
    // Si otro proceso creó la suya a la vez, vale la que haya quedado guardada.
    // shortcut: no es un bloqueo real, se cierra con instancia única cuando haya UI.
    Ok(Secret::new(entry.get_password().map_err(storage_error)?))
}

impl TokenStore for KeyringTokenStore {
    fn load(&self, account: &AccountId) -> Result<Option<Secret>> {
        match entry(account)?.get_password() {
            Ok(token) => Ok(Some(Secret::new(token))),
            Err(KeyringError::NoEntry) => Ok(None),
            Err(e) => Err(storage_error(e)),
        }
    }

    fn save(&self, account: &AccountId, token: &Secret) -> Result<()> {
        entry(account)?
            .set_password(token.expose())
            .map_err(storage_error)
    }

    fn delete(&self, account: &AccountId) -> Result<()> {
        match entry(account)?.delete_credential() {
            Ok(()) | Err(KeyringError::NoEntry) => Ok(()),
            Err(e) => Err(storage_error(e)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn el_error_no_incluye_los_bytes_del_secreto() {
        let e = storage_error(KeyringError::BadEncoding(b"token-real".to_vec()));
        assert!(!format!("{e:?} {e}").contains("token-real"));
    }

    #[test]
    #[ignore = "usa el almacén de credenciales real del sistema y crea la clave de nido si no existe"]
    fn la_clave_de_la_base_es_estable_y_valida() {
        let (a, b) = (database_key().unwrap(), database_key().unwrap());
        assert!(a == b);
        assert_eq!(a.expose().len(), 64);
        assert!(a.expose().bytes().all(|c| c.is_ascii_hexdigit()));
    }

    #[test]
    #[ignore = "usa el almacén de credenciales real del sistema"]
    fn guarda_lee_y_borra() {
        let id = AccountId("prueba-automatica".into());
        let store = KeyringTokenStore;
        // Longitud holgada para un refresh token de Google.
        let token = Secret::new("x".repeat(512));
        store.save(&id, &token).unwrap();
        assert!(store.load(&id).unwrap() == Some(token));
        store.delete(&id).unwrap();
        assert!(store.load(&id).unwrap().is_none());
        store.delete(&id).unwrap();
    }
}
