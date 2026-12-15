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
