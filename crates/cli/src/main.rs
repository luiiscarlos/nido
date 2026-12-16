use std::process::ExitCode;

use nido_app::search::Server as SearchServer;
use nido_auth::oauth::{OAuth, OAuthAuthenticator, OAuthConfig};
use nido_auth::secrets::{KeyringTokenStore, database_key};
use nido_domain::error::{Error, Result};
use nido_domain::model::{
    Account, Address, Change, MailboxRole, MessageBody, MessageKey, OutgoingMessage, Scope,
    SmartMailbox, SyncCursor, ThreadSummary,
};
use nido_domain::ports::{Authenticator, MailBackend, MailSender, MessageStore, TokenStore};
use nido_gmail::GmailBackend;
use nido_store::Store;

/// Ruta del JSON de Google; por defecto, dentro de la carpeta no versionada.
const CREDENTIALS_ENV: &str = "NIDO_GOOGLE_OAUTH";
const CREDENTIALS_PATH: &str = ".local/google-oauth.json";
/// Base de datos local (cifrada); por defecto, dentro de la carpeta no versionada.
const DB_ENV: &str = "NIDO_DB";
const DB_PATH: &str = ".local/nido.db";

const USAGE: &str = "\
Uso:
  nido login                      iniciar sesión en Gmail
  nido mailboxes <correo>         listar los buzones
  nido headers <correo> [cursor]  una página de mensajes, desde el principio o desde un cursor
  nido sync <correo>              sincronizar la cuenta con la base local
  nido sync                       sincronizar todas las cuentas de la base local
  nido unified <vista> [página]   bandeja de todas las cuentas: inbox, sent, drafts, archive,
                                  trash, junk, all, unread o starred
  nido pin <correo> <conversación>     fijar una conversación (id de `threads`); `unpin` la suelta
  nido threads <correo> <buzón> [página]   conversaciones de la base local (ids de `mailboxes`)
  nido unread <correo>            conversaciones sin leer por buzón, en la base local
  nido search <correo> <consulta> [--local|--server]   buscar en la base local (asunto, personas y cuerpos
                                  guardados) y, si salen pocos, en Gmail; --local nunca pregunta a Gmail
                                  (sin red) y --server pregunta siempre
  nido prefetch <correo>          guardar los cuerpos de los mensajes recientes y pequeños
  nido save <correo> <id> <n> [carpeta]   guardar el adjunto n (de `read`) sin sobrescribir nada
  nido read <correo> <id>         leer un mensaje (cuerpo en texto y adjuntos)
  nido send <correo> <para> <asunto>     enviar un mensaje; el texto se lee de la entrada estándar
  nido reply <correo> <id>               responder a un mensaje; texto por la entrada estándar
  nido forward <correo> <id> <para>      reenviar un mensaje (con sus adjuntos); texto por la entrada estándar
  nido mark <correo> <id> <read|unread|star|unstar>   cambiar una marca del mensaje
  nido move <correo> <id> <desde> <hacia>             mover entre buzones (ids de `mailboxes`)
  nido label <correo> <id> <buzón>                    añadir un buzón o etiqueta
  nido unlabel <correo> <id> <buzón>                  quitar un buzón o etiqueta
  nido trash <correo> <id>                            mover a la papelera

  `send` y `forward` aceptan --cc y --bcc con direcciones separadas por comas;
  `send` también acepta varias en <para>.";

#[tokio::main(flavor = "current_thread")]
async fn main() -> ExitCode {
    let mut args: Vec<String> = std::env::args().skip(1).collect();
    // Solo `send` y `forward` aceptan copias; en otro comando el flag sobra y falla el uso.
    let copies = matches!(args.first().map(String::as_str), Some("send" | "forward"));
    let (cc, bcc) = if copies {
        (take_flag(&mut args, "--cc"), take_flag(&mut args, "--bcc"))
    } else {
        (vec![], vec![])
    };
    let searching = args.first().map(String::as_str) == Some("search");
    let local = searching && take_switch(&mut args, "--local");
    let server = searching && take_switch(&mut args, "--server");
    let result = match args.iter().map(String::as_str).collect::<Vec<_>>()[..] {
        ["login"] => login().await,
        ["mailboxes", email] => mailboxes(email).await,
        ["headers", email] => headers(email, None).await,
        ["headers", email, cursor] => headers(email, Some(cursor)).await,
        ["sync"] => sync_all().await,
        ["sync", email] => sync(email).await,
        ["threads", email, mailbox] => threads(email, mailbox, 0),
        ["threads", email, mailbox, page] => match page.parse::<usize>() {
            Ok(page) if page > 0 => threads(email, mailbox, page - 1),
            _ => Err(Error::Protocol(
                "la página debe ser un número desde 1".into(),
            )),
        },
        ["unread", email] => unread(email),
        ["unified", view] => unified(view, 0),
        ["unified", view, page] => match page.parse::<usize>() {
            Ok(page) if page > 0 => unified(view, page - 1),
            _ => Err(Error::Protocol(
                "la página debe ser un número desde 1".into(),
            )),
        },
        ["pin", email, thread] => pin(email, thread, true),
        ["unpin", email, thread] => pin(email, thread, false),
        ["search", _, _] if local && server => Err(Error::Protocol(
            "--local y --server se excluyen entre sí".into(),
        )),
        ["search", email, query] => search(email, query, local, server).await,
        ["prefetch", email] => prefetch(email).await,
        ["save", email, id, n] => save(email, id, n, None).await,
        ["save", email, id, n, dir] => save(email, id, n, Some(dir)).await,
        ["read", email, id] => read(email, id).await,
        ["send", email, to, subject] => send(email, to, subject, cc, bcc).await,
        ["reply", email, id] => reply(email, id).await,
        ["mark", email, id, mark] => mark_message(email, id, mark).await,
        ["move", _, _, from, to] if from == to => Err(Error::Protocol(
            "el buzón de origen y el de destino son el mismo".into(),
        )),
        ["move", email, id, from, to] => {
            modify(email, id, vec![to.into()], vec![from.into()]).await
        }
        ["label", email, id, mailbox] => modify(email, id, vec![mailbox.into()], vec![]).await,
        ["unlabel", email, id, mailbox] => modify(email, id, vec![], vec![mailbox.into()]).await,
        ["trash", email, id] => trash(email, id).await,
        ["forward", email, id, to] => forward(email, id, to, cc, bcc).await,
        _ => {
            println!("nido {}\n\n{USAGE}", env!("CARGO_PKG_VERSION"));
            // Sin argumentos es la ayuda; con argumentos que no encajan, un error.
            return if args.is_empty() {
                ExitCode::SUCCESS
            } else {
                ExitCode::FAILURE
            };
        }
    };
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("Error: {e}");
            ExitCode::FAILURE
        }
    }
}

fn gmail_oauth() -> Result<OAuth> {
    let path = std::env::var(CREDENTIALS_ENV).unwrap_or_else(|_| CREDENTIALS_PATH.into());
    let json = std::fs::read_to_string(&path)
        .map_err(|_| Error::Storage(format!("no se puede leer {path}")))?;
    let credentials = nido_gmail::ClientCredentials::from_json(&json)?;
    OAuth::new(OAuthConfig {
        client_id: credentials.client_id,
        client_secret: Some(credentials.client_secret),
        auth_url: nido_gmail::AUTH_URL.into(),
        token_url: nido_gmail::TOKEN_URL.into(),
        scopes: vec![nido_gmail::SCOPE.into()],
        auth_params: nido_gmail::AUTH_PARAMS
            .map(|(k, v)| (k.into(), v.into()))
            .into(),
    })
}

async fn login() -> Result<()> {
    let oauth = gmail_oauth()?;
    let tokens = oauth
        .login(|url| println!("Abre esta dirección en el navegador:\n\n{url}\n"))
        .await?;
    let email = nido_gmail::profile_email(&tokens.access).await?;
    let account = nido_gmail::account_id(&email);
    KeyringTokenStore.save(&account, &tokens.refresh)?;

    // Comprueba que la sesión guardada sirve de verdad para renovar el acceso.
    OAuthAuthenticator::new(oauth, KeyringTokenStore)
        .access_token(&account)
        .await?;
    println!("Sesión iniciada y guardada: {email}");
    Ok(())
}

fn backend(email: &str) -> Result<GmailBackend<OAuthAuthenticator<KeyringTokenStore>>> {
    let auth = OAuthAuthenticator::new(gmail_oauth()?, KeyringTokenStore);
    GmailBackend::new(auth, nido_gmail::account_id(email))
}

async fn mailboxes(email: &str) -> Result<()> {
    for m in backend(email)?.list_mailboxes().await? {
        let role = m.role.map(|r| format!(" ({r:?})")).unwrap_or_default();
        println!("{}\t{}{role}", printable(&m.id), printable(&m.name));
    }
    Ok(())
}

fn print_header(h: &nido_domain::model::MessageHeader) {
    println!(
        "{} {}\t{}\t{}\t[{}]",
        if h.flags.seen { " " } else { "*" },
        printable(&h.key.id),
        printable(h.from.as_ref().map_or("", |a| &a.email)),
        printable(h.subject.as_deref().unwrap_or("(sin asunto)")),
        printable(&h.mailboxes.join(", ")),
    );
}

async fn headers(email: &str, cursor: Option<&str>) -> Result<()> {
    let cursor = cursor.map(|c| SyncCursor(c.into()));
    let page = backend(email)?.sync(cursor.as_ref()).await?;
    for h in &page.changed {
        print_header(h);
    }
    println!(
        "\n{} con cambios, {} borrados. {}\nCursor: {}",
        page.changed.len(),
        page.removed.len(),
        if page.has_more {
            "Quedan más páginas."
        } else {
            "Al día."
        },
        printable(&page.cursor.0)
    );
    Ok(())
}

fn open_store() -> Result<Store> {
    let path = std::env::var(DB_ENV).unwrap_or_else(|_| DB_PATH.into());
    Store::open(path.as_ref(), &database_key()?)
}

async fn sync(email: &str) -> Result<()> {
    let store = open_store()?;
    let account = Account {
        id: nido_gmail::account_id(email),
        email: email.into(),
        provider: "gmail".into(),
    };
    let r = nido_app::sync::sync_account(&backend(email)?, &store, &account).await?;
    println!(
        "{} con cambios, {} borrados.{}",
        r.changed,
        r.removed,
        if r.restarted {
            " El punto de sincronización había caducado: se descargó todo de nuevo."
        } else {
            ""
        }
    );
    Ok(())
}

async fn sync_all() -> Result<()> {
    let accounts = open_store()?.accounts()?;
    if accounts.is_empty() {
        return Err(Error::Protocol(
            "no hay cuentas en la base; sincroniza una con `nido sync <correo>`".into(),
        ));
    }
    let mut failed = 0;
    for account in accounts {
        println!("{}", printable(&account.email));
        if let Err(e) = sync(&account.email).await {
            eprintln!("Error: {e}");
            failed += 1;
        }
    }
    if failed > 0 {
        return Err(Error::Protocol(format!(
            "{failed} cuentas no se sincronizaron"
        )));
    }
    Ok(())
}

const THREAD_PAGE: usize = 25;
/// Asks Gmail too when the local search finds fewer than this many.
const SEARCH_MIN_LOCAL: usize = 5;

fn print_thread(t: &ThreadSummary, show_account: bool) {
    let who: Vec<_> = t
        .participants
        .iter()
        .map(|a| a.name.as_deref().unwrap_or(&a.email))
        .collect();
    println!(
        "{} {}{}\t({}{})\t{}\t{}\t{}",
        if t.unread > 0 { "*" } else { " " },
        if show_account {
            format!("{} ", printable(&t.latest.key.account.0))
        } else {
            String::new()
        },
        printable(&t.id),
        t.messages,
        if t.unread > 0 {
            format!(", {} sin leer", t.unread)
        } else {
            String::new()
        },
        printable(&who.join(", ")),
        printable(t.latest.subject.as_deref().unwrap_or("(sin asunto)")),
        printable(t.latest.snippet.as_deref().unwrap_or("")),
    );
}

/// Lists a scope: the pinned conversations first (on the first page), then the page asked for.
fn list(scope: &Scope, page: usize, show_account: bool) -> Result<()> {
    let store = open_store()?;
    if page == 0 {
        for t in store.pinned_threads(scope)? {
            print!("[fijada] ");
            print_thread(&t, show_account);
        }
    }
    let found = store.threads(scope, THREAD_PAGE, page.saturating_mul(THREAD_PAGE))?;
    for t in &found {
        print_thread(t, show_account);
    }
    println!(
        "\n{} conversaciones. Sin leer en total: {}.",
        found.len(),
        store.unread_count(scope)?
    );
    Ok(())
}

fn threads(email: &str, mailbox: &str, page: usize) -> Result<()> {
    let scope = Scope::Mailbox {
        account: nido_gmail::account_id(email),
        mailbox: mailbox.into(),
    };
    list(&scope, page, false)
}

fn unified(view: &str, page: usize) -> Result<()> {
    let role = |r| SmartMailbox::Role(r);
    let view = match view {
        "inbox" => role(MailboxRole::Inbox),
        "sent" => role(MailboxRole::Sent),
        "drafts" => role(MailboxRole::Drafts),
        "archive" => role(MailboxRole::Archive),
        "trash" => role(MailboxRole::Trash),
        "junk" => role(MailboxRole::Junk),
        "all" => role(MailboxRole::All),
        "unread" => SmartMailbox::Unread,
        "starred" => SmartMailbox::Starred,
        _ => return Err(Error::Protocol("vista desconocida".into())),
    };
    list(&Scope::Smart(view), page, true)
}

fn pin(email: &str, thread: &str, pinned: bool) -> Result<()> {
    open_store()?.set_pinned(&nido_gmail::account_id(email), thread, pinned)?;
    println!("Hecho.");
    Ok(())
}

fn unread(email: &str) -> Result<()> {
    for (mailbox, n) in open_store()?.unread_counts(&nido_gmail::account_id(email))? {
        println!("{}\t{n}", printable(&mailbox));
    }
    Ok(())
}

/// Shows at most this many results; each server result costs a request.
const SEARCH_LIMIT: usize = 25;

async fn search(email: &str, query: &str, local_only: bool, always: bool) -> Result<()> {
    let store = open_store()?;
    let account = nido_gmail::account_id(email);
    let (found, notice) = if local_only {
        (store.search(&account, query, SEARCH_LIMIT)?, None)
    } else {
        let policy = if always {
            SearchServer::Always
        } else {
            SearchServer::IfFewerThan(SEARCH_MIN_LOCAL)
        };
        let r = nido_app::search::search(
            &backend(email)?,
            &store,
            &account,
            query,
            SEARCH_LIMIT,
            policy,
        )
        .await?;
        (r.headers, r.server_error)
    };
    for h in &found {
        print_header(h);
    }
    println!("\n{} resultados.", found.len());
    if let Some(e) = notice {
        eprintln!(
            "Aviso: no se pudo buscar en Gmail ({e}); solo se muestran los resultados locales."
        );
    }
    Ok(())
}

/// Messages of the last 30 days, up to 1 MiB each, at most 300 per run.
const PREFETCH_DAYS: i64 = 30;
const PREFETCH_MAX_SIZE: u64 = 1 << 20;
const PREFETCH_LIMIT: usize = 300;

async fn prefetch(email: &str) -> Result<()> {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| i64::try_from(d.as_secs()).unwrap_or(0));
    let r = nido_app::prefetch::prefetch(
        &backend(email)?,
        &open_store()?,
        &nido_gmail::account_id(email),
        now - PREFETCH_DAYS * 86_400,
        PREFETCH_MAX_SIZE,
        PREFETCH_LIMIT,
    )
    .await?;
    println!("{} guardados, {} sin poder guardar.", r.fetched, r.failed);
    Ok(())
}

/// Where `save` puts attachments if no folder is given: inside the folder that is not versioned.
const DOWNLOADS_PATH: &str = ".local/adjuntos";

async fn save(email: &str, id: &str, n: &str, dir: Option<&str>) -> Result<()> {
    let index = match n.parse::<usize>() {
        Ok(n) if n > 0 => n - 1,
        _ => {
            return Err(Error::Protocol(
                "el adjunto debe ser un número desde 1".into(),
            ));
        }
    };
    let dir = std::path::Path::new(dir.unwrap_or(DOWNLOADS_PATH));
    std::fs::create_dir_all(dir)
        .map_err(|_| Error::Storage("no se puede crear la carpeta de destino".into()))?;
    let attachment =
        nido_app::read::read_attachment(&backend(email)?, &key(email, id), index).await?;
    let path = nido_app::attachments::save_attachment(dir, &attachment)?;
    println!("Guardado en {}", printable(&path.display().to_string()));
    Ok(())
}

async fn read(email: &str, id: &str) -> Result<()> {
    let m = nido_app::read::read_message(&backend(email)?, &open_store()?, &key(email, id)).await?;
    let h = &m.header;
    println!(
        "De: {}",
        printable(h.from.as_ref().map_or("", |a| &a.email))
    );
    println!(
        "Asunto: {}",
        printable(h.subject.as_deref().unwrap_or("(sin asunto)"))
    );
    // Solo el texto: el HTML no se muestra sin sanear. Se conservan los saltos de línea.
    let text = m.body.text.as_deref().unwrap_or("(sin texto)");
    println!(
        "\n{}",
        text.lines().map(printable).collect::<Vec<_>>().join("\n")
    );
    for (i, a) in m.attachments.iter().enumerate() {
        println!(
            "Adjunto {}: {} ({}, {} bytes)",
            i + 1,
            printable(a.filename.as_deref().unwrap_or("(sin nombre)")),
            printable(&a.content_type),
            a.size
        );
    }
    Ok(())
}

fn address(email: &str) -> Address {
    Address {
        name: None,
        email: email.into(),
    }
}

fn addresses(list: &str) -> Vec<Address> {
    list.split(',')
        .map(str::trim)
        .filter(|a| !a.is_empty())
        .map(address)
        .collect()
}

/// Quita `--flag <valor>` de los argumentos y devuelve sus direcciones.
fn take_flag(args: &mut Vec<String>, flag: &str) -> Vec<Address> {
    match args.iter().position(|a| a == flag) {
        Some(i) if i + 1 < args.len() => {
            let value = args.remove(i + 1);
            args.remove(i);
            addresses(&value)
        }
        _ => vec![],
    }
}

/// Quita un interruptor sin valor (`--local`) y dice si estaba.
fn take_switch(args: &mut Vec<String>, flag: &str) -> bool {
    let before = args.len();
    args.retain(|a| a != flag);
    args.len() != before
}

fn stdin_text() -> Result<String> {
    use std::io::Read;
    // Tope de 1 MiB: es el texto de un mensaje escrito a mano, no un adjunto.
    let mut text = String::new();
    std::io::stdin()
        .take(1 << 20)
        .read_to_string(&mut text)
        .map_err(|_| Error::Storage("no se puede leer la entrada estándar".into()))?;
    Ok(text)
}

fn key(email: &str, id: &str) -> MessageKey {
    MessageKey {
        account: nido_gmail::account_id(email),
        id: id.into(),
    }
}

async fn fetch(email: &str, id: &str) -> Result<nido_domain::model::Message> {
    backend(email)?.fetch_message(&key(email, id)).await
}

async fn modify(email: &str, id: &str, add: Vec<String>, remove: Vec<String>) -> Result<()> {
    let change = Change {
        add,
        remove,
        ..Change::default()
    };
    nido_app::actions::modify(&backend(email)?, &open_store()?, &key(email, id), &change).await?;
    println!("Hecho.");
    Ok(())
}

async fn trash(email: &str, id: &str) -> Result<()> {
    nido_app::actions::trash(&backend(email)?, &open_store()?, &key(email, id)).await?;
    println!("Mensaje movido a la papelera.");
    Ok(())
}

async fn mark_message(email: &str, id: &str, mark: &str) -> Result<()> {
    let mut change = Change::default();
    match mark {
        "read" => change.seen = Some(true),
        "unread" => change.seen = Some(false),
        "star" => change.flagged = Some(true),
        "unstar" => change.flagged = Some(false),
        _ => return Err(Error::Protocol("marca desconocida".into())),
    }
    nido_app::actions::modify(&backend(email)?, &open_store()?, &key(email, id), &change).await?;
    println!("Hecho.");
    Ok(())
}

async fn send(
    email: &str,
    to: &str,
    subject: &str,
    cc: Vec<Address>,
    bcc: Vec<Address>,
) -> Result<()> {
    let to = addresses(to);
    if to.is_empty() {
        return Err(Error::Protocol("falta el destinatario".into()));
    }
    let message = OutgoingMessage {
        from: address(email),
        to,
        cc,
        bcc,
        subject: subject.into(),
        body: MessageBody {
            text: Some(stdin_text()?),
            html: None,
        },
        in_reply_to: None,
        references: vec![],
        attachments: vec![],
    };
    backend(email)?.send(&message).await?;
    println!("Mensaje enviado.");
    Ok(())
}

async fn reply(email: &str, id: &str) -> Result<()> {
    let original = fetch(email, id).await?;
    let message = nido_app::compose::reply(&original, address(email), &stdin_text()?)?;
    backend(email)?.send(&message).await?;
    println!("Respuesta enviada.");
    Ok(())
}

async fn forward(
    email: &str,
    id: &str,
    to: &str,
    cc: Vec<Address>,
    bcc: Vec<Address>,
) -> Result<()> {
    let original = fetch(email, id).await?;
    let mut message =
        nido_app::compose::forward(&original, address(email), address(to), &stdin_text()?);
    (message.cc, message.bcc) = (cc, bcc);
    backend(email)?.send(&message).await?;
    println!("Mensaje reenviado.");
    Ok(())
}

/// Quita los caracteres de control y los de dirección o ancho cero: un asunto malicioso podría dar órdenes a la terminal o invertir lo que se ve.
fn printable(text: &str) -> String {
    text.chars().filter(|&c| !c.is_control() && !matches!(c, '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}' | '\u{feff}')).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn take_flag_saca_el_valor_y_deja_el_resto() {
        let mut args: Vec<String> = ["send", "--cc", "a@x.com, b@x.com", "yo"]
            .map(Into::into)
            .into();
        let cc = take_flag(&mut args, "--cc");
        assert_eq!(args, ["send", "yo"]);
        assert_eq!(cc.len(), 2);
        assert!(take_flag(&mut args, "--bcc").is_empty());
    }

    #[test]
    fn take_switch_quita_el_interruptor_y_lo_avisa() {
        let mut args: Vec<String> = ["search", "--local", "yo", "hola"].map(Into::into).into();
        assert!(take_switch(&mut args, "--local"));
        assert_eq!(args, ["search", "yo", "hola"]);
        assert!(!take_switch(&mut args, "--local"));
    }

    #[test]
    fn printable_quita_las_secuencias_de_terminal() {
        assert_eq!(printable("a\u{1b}]0;x\u{7}\u{9b}b ñ"), "a]0;xb ñ");
    }
}
