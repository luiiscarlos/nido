//! Sincronización de una cuenta con su proveedor, genérica sobre los puertos.

use std::collections::HashSet;

use nido_domain::error::{Error, Result};
use nido_domain::model::{Account, MessageKey};
use nido_domain::ports::{MailBackend, MessageStore};

#[derive(Debug, Default, PartialEq, Eq)]
pub struct SyncReport {
    pub changed: usize,
    pub removed: usize,
    /// El cursor había caducado y se descargó todo de nuevo.
    pub restarted: bool,
}

/// Guarda la cuenta y sus buzones y trae los cambios desde el último cursor guardado, página a
/// página: cada página se aplica en una transacción, así que un corte se reanuda donde quedó.
///
/// Si el servidor rechaza el cursor (`CursorExpired`), empieza de cero (una sola vez por
/// ejecución) y, en la última página, borra en la misma transacción lo que ya no reaparece. Las
/// llamadas al almacén bloquean el hilo unos milisegundos por página.
///
/// shortcut: la lista de mensajes vistos al reempezar vive en memoria; si ese proceso se corta a
/// mitad de la descarga, el siguiente retoma el cursor parcial y no borra los huérfanos hasta la
/// próxima caducidad.
pub async fn sync_account<B, S>(backend: &B, store: &S, account: &Account) -> Result<SyncReport>
where
    B: MailBackend + Sync,
    S: MessageStore + Sync,
{
    store.save_account(account)?;
    store.save_mailboxes(&account.id, &backend.list_mailboxes().await?)?;

    let mut report = SyncReport::default();
    let mut cursor = store.cursor(&account.id)?;
    // `Some` solo mientras se descarga todo de nuevo tras una caducidad.
    let mut seen: Option<HashSet<String>> = None;

    loop {
        let mut page = match backend.sync(cursor.as_ref()).await {
            Err(Error::CursorExpired) if cursor.is_some() && !report.restarted => {
                cursor = None;
                seen = Some(HashSet::new());
                report.restarted = true;
                continue;
            }
            other => other?,
        };
        if let Some(seen) = &mut seen {
            seen.extend(page.changed.iter().map(|h| h.key.id.clone()));
            if !page.has_more {
                // Mismo `apply_page` que el cursor final: un corte no separa ambas cosas.
                page.removed.extend(stale(store, account, seen)?);
            }
        }
        store.apply_page(&account.id, &page)?;
        report.changed += page.changed.len();
        report.removed += page.removed.len();
        if !page.has_more {
            return Ok(report);
        }
        cursor = Some(page.cursor);
    }
}

/// Mensajes locales que no han reaparecido en la descarga completa.
fn stale<S: MessageStore>(
    store: &S,
    account: &Account,
    seen: &HashSet<String>,
) -> Result<Vec<MessageKey>> {
    Ok(store
        .message_ids(&account.id)?
        .into_iter()
        .filter(|id| !seen.contains(id))
        .map(|id| MessageKey {
            account: account.id.clone(),
            id,
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use nido_domain::model::{
        AccountId, AttachmentInfo, Change, Flags, Listing, Mailbox, MailboxRole, Message,
        MessageBody, MessageHeader, Scope, StoredMessage, SyncCursor, SyncPage, ThreadSummary,
        Timestamp,
    };
    use std::collections::{BTreeSet, VecDeque};
    use std::sync::Mutex;

    fn account() -> Account {
        Account {
            id: AccountId("a".into()),
            email: "a@example.com".into(),
            provider: "fake".into(),
        }
    }

    fn header(id: &str) -> MessageHeader {
        MessageHeader {
            verified: false,
            thread_id: None,
            snippet: None,
            size: None,
            key: MessageKey {
                account: account().id,
                id: id.into(),
            },
            mailboxes: vec!["INBOX".into()],
            message_id: None,
            references: vec![],
            subject: None,
            from: None,
            reply_to: None,
            to: vec![],
            cc: vec![],
            date: None,
            flags: Flags::default(),
        }
    }

    fn page(ids: &[&str], removed: &[&str], cursor: &str, has_more: bool) -> Result<SyncPage> {
        Ok(SyncPage {
            changed: ids.iter().map(|i| header(i)).collect(),
            removed: removed.iter().map(|i| header(i).key).collect(),
            cursor: SyncCursor(cursor.into()),
            has_more,
        })
    }

    /// Responde con las páginas guardadas, en orden, y anota los cursores que recibe.
    struct Script {
        pages: Mutex<VecDeque<Result<SyncPage>>>,
        asked: Mutex<Vec<Option<String>>>,
    }

    impl Script {
        fn new(pages: Vec<Result<SyncPage>>) -> Self {
            Self {
                pages: Mutex::new(pages.into()),
                asked: Mutex::default(),
            }
        }
    }

    impl MailBackend for Script {
        async fn list_mailboxes(&self) -> Result<Vec<Mailbox>> {
            Ok(vec![])
        }
        async fn sync(&self, cursor: Option<&SyncCursor>) -> Result<SyncPage> {
            self.asked.lock().unwrap().push(cursor.map(|c| c.0.clone()));
            self.pages
                .lock()
                .unwrap()
                .pop_front()
                .expect("más peticiones de las esperadas")
        }
        async fn fetch_original(&self, _: &MessageKey) -> Result<nido_domain::model::Attachment> {
            unimplemented!()
        }
        async fn fetch_message(&self, _: &MessageKey) -> Result<Message> {
            Ok(Message {
                header: header("x"),
                body: MessageBody::default(),
                attachments: vec![],
            })
        }
        async fn modify(&self, _: &MessageKey, _: &Change) -> Result<()> {
            Err(Error::Unsupported("modify"))
        }
        async fn trash(&self, _: &MessageKey) -> Result<()> {
            Err(Error::Unsupported("trash"))
        }
        async fn search(&self, _: &str, _: usize) -> Result<Vec<MessageHeader>> {
            unimplemented!()
        }
    }

    #[derive(Default)]
    struct Memory {
        ids: Mutex<BTreeSet<String>>,
        cursor: Mutex<Option<SyncCursor>>,
    }

    impl MessageStore for Memory {
        fn save_account(&self, _: &Account) -> Result<()> {
            Ok(())
        }
        fn accounts(&self) -> Result<Vec<Account>> {
            Ok(vec![])
        }
        fn save_mailboxes(&self, _: &AccountId, _: &[Mailbox]) -> Result<()> {
            Ok(())
        }
        fn mailboxes(&self, _: &AccountId) -> Result<Vec<Mailbox>> {
            Ok(vec![])
        }
        fn apply_page(&self, _: &AccountId, page: &SyncPage) -> Result<()> {
            let mut ids = self.ids.lock().unwrap();
            ids.extend(page.changed.iter().map(|h| h.key.id.clone()));
            for k in &page.removed {
                ids.remove(&k.id);
            }
            *self.cursor.lock().unwrap() = Some(page.cursor.clone());
            Ok(())
        }
        fn cursor(&self, _: &AccountId) -> Result<Option<SyncCursor>> {
            Ok(self.cursor.lock().unwrap().clone())
        }
        fn message_ids(&self, _: &AccountId) -> Result<Vec<String>> {
            Ok(self.ids.lock().unwrap().iter().cloned().collect())
        }
        fn headers(
            &self,
            _: &AccountId,
            _: &str,
            _: usize,
            _: usize,
        ) -> Result<Vec<MessageHeader>> {
            unimplemented!()
        }
        fn threads(
            &self,
            _: &Scope,
            _: &Listing,
            _: usize,
            _: usize,
        ) -> Result<Vec<ThreadSummary>> {
            unimplemented!()
        }
        fn pinned_threads(&self, _: &Scope, _: &Listing) -> Result<Vec<ThreadSummary>> {
            unimplemented!()
        }
        fn set_pinned(&self, _: &AccountId, _: &str, _: bool) -> Result<()> {
            unimplemented!()
        }
        fn unread_count(&self, _: &Scope) -> Result<usize> {
            unimplemented!()
        }
        fn message_count(&self, _: &Scope, _: &Listing) -> Result<usize> {
            unimplemented!()
        }
        fn header(&self, _: &MessageKey) -> Result<Option<MessageHeader>> {
            unimplemented!()
        }
        fn body(&self, _: &MessageKey) -> Result<Option<StoredMessage>> {
            unimplemented!()
        }
        fn body_start(&self, _: &MessageKey, _: usize) -> Result<Option<String>> {
            unimplemented!()
        }
        fn save_body(&self, _: &MessageKey, _: &MessageBody, _: &[AttachmentInfo]) -> Result<bool> {
            unimplemented!()
        }
        fn uncached(
            &self,
            _: &AccountId,
            _: Timestamp,
            _: u64,
            _: usize,
        ) -> Result<Vec<MessageKey>> {
            unimplemented!()
        }
        fn thread(
            &self,
            _: &AccountId,
            _: &str,
            _: Option<MailboxRole>,
        ) -> Result<Vec<MessageHeader>> {
            unimplemented!()
        }
        fn unread_counts(&self, _: &AccountId) -> Result<Vec<(String, usize)>> {
            unimplemented!()
        }
        fn apply_change(&self, _: &MessageKey, _: &Change) -> Result<()> {
            unimplemented!()
        }
        fn apply_trash(&self, _: &MessageKey, _: &str) -> Result<()> {
            unimplemented!()
        }
        fn search(&self, _: &AccountId, _: &str, _: usize) -> Result<Vec<MessageHeader>> {
            unimplemented!()
        }
    }

    fn ids(store: &Memory) -> Vec<String> {
        store.ids.lock().unwrap().iter().cloned().collect()
    }

    #[tokio::test]
    async fn aplica_todas_las_paginas_y_guarda_el_ultimo_cursor() {
        let backend = Script::new(vec![
            page(&["a", "b"], &[], "1", true),
            page(&["c"], &["a"], "2", false),
        ]);
        let store = Memory::default();
        let r = sync_account(&backend, &store, &account()).await.unwrap();
        assert_eq!(
            r,
            SyncReport {
                changed: 3,
                removed: 1,
                restarted: false
            }
        );
        assert_eq!(ids(&store), ["b", "c"]);
        assert_eq!(
            store.cursor(&account().id).unwrap(),
            Some(SyncCursor("2".into()))
        );
        assert_eq!(
            *backend.asked.lock().unwrap(),
            [None, Some("1".to_string())]
        );
    }

    #[tokio::test]
    async fn la_segunda_sincronizacion_continua_desde_el_cursor_guardado() {
        let store = Memory::default();
        let first = Script::new(vec![page(&["a"], &[], "7", false)]);
        sync_account(&first, &store, &account()).await.unwrap();
        let second = Script::new(vec![page(&["b"], &[], "8", false)]);
        sync_account(&second, &store, &account()).await.unwrap();
        assert_eq!(*second.asked.lock().unwrap(), [Some("7".to_string())]);
        assert_eq!(ids(&store), ["a", "b"]);
    }

    #[tokio::test]
    async fn si_el_cursor_caduca_empieza_de_cero_y_borra_lo_que_no_reaparece() {
        let store = Memory::default();
        let first = Script::new(vec![page(&["a", "b", "c"], &[], "7", false)]);
        sync_account(&first, &store, &account()).await.unwrap();

        let second = Script::new(vec![
            Err(Error::CursorExpired),
            page(&["a"], &[], "20", true),
            page(&["c"], &[], "21", false),
        ]);
        let r = sync_account(&second, &store, &account()).await.unwrap();
        assert_eq!(
            *second.asked.lock().unwrap(),
            [Some("7".to_string()), None, Some("20".to_string())]
        );
        assert_eq!(ids(&store), ["a", "c"]);
        assert_eq!(
            r,
            SyncReport {
                changed: 2,
                removed: 1,
                restarted: true
            }
        );
        assert_eq!(
            store.cursor(&account().id).unwrap(),
            Some(SyncCursor("21".into()))
        );
    }

    #[tokio::test]
    async fn un_cursor_caducado_al_empezar_de_cero_es_un_error() {
        let backend = Script::new(vec![Err(Error::CursorExpired)]);
        let r = sync_account(&backend, &Memory::default(), &account()).await;
        assert!(matches!(r, Err(Error::CursorExpired)));
    }

    #[tokio::test]
    async fn solo_se_reinicia_una_vez_por_ejecucion() {
        let store = Memory::default();
        let first = Script::new(vec![page(&["a"], &[], "7", false)]);
        sync_account(&first, &store, &account()).await.unwrap();
        let second = Script::new(vec![
            Err(Error::CursorExpired),
            page(&["a"], &[], "20", true),
            Err(Error::CursorExpired),
        ]);
        let r = sync_account(&second, &store, &account()).await;
        assert!(matches!(r, Err(Error::CursorExpired)));
    }
}
