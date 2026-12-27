// No console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod actions;
mod background;
mod compose;
mod failure;
mod files;
mod mailto;
mod navigation;
mod notices;
mod outbox;
mod photos;
mod print;
mod session;
mod signatures;
mod spelling;
mod tray;
mod views;

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use failure::Failure;
use nido_app::logos::Checked;
use nido_app::text::printable;
use nido_domain::model::{AccountId, Language, Listing, MessageKey};
use nido_domain::ports::{MailBackend, MessageStore};
use nido_store::Store;
use serde::Serialize;
use tauri::Manager;
use views::{
    AccountBoxes, MessageDto, PAGE, Place, Sort, ThreadsPage, ViewDto, account_boxes, message_dto,
    prune_views, sort_of, thread_dtos, view_scope,
};

/// Local database; `NIDO_DB` overrides it (same variable as the CLI).
const DB_ENV: &str = "NIDO_DB";

/// The database, opened the first time a command needs it (it asks the keyring for the key).
#[derive(Default)]
struct Core(Mutex<Option<Arc<Store>>>);

impl Core {
    fn store(&self, app: &tauri::AppHandle) -> Result<Arc<Store>, Failure> {
        // A panic elsewhere must not leave every command failing: the slot is only ever `None` or a
        // ready store.
        let mut slot = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(store) = &*slot {
            return Ok(store.clone());
        }
        let path: PathBuf = match std::env::var_os(DB_ENV) {
            Some(path) => path.into(),
            None => {
                let dir = app.path().app_data_dir().map_err(Failure::storage)?;
                std::fs::create_dir_all(&dir).map_err(Failure::storage)?;
                dir.join("nido.db")
            }
        };
        let key = nido_auth::secrets::database_key()?;
        let store = Arc::new(Store::open(&path, &key)?);
        *slot = Some(store.clone());
        Ok(store)
    }
}

#[derive(Serialize)]
struct CoreStatus {
    version: &'static str,
    accounts: usize,
}

// Commands are `async` so opening the database and asking the keyring never block the window.
// The error text has no personal data (see `Error`).
#[tauri::command(async)]
fn core_status(app: tauri::AppHandle, core: tauri::State<Core>) -> Result<CoreStatus, Failure> {
    let accounts = core.store(&app)?.accounts()?;
    Ok(CoreStatus {
        version: env!("CARGO_PKG_VERSION"),
        accounts: accounts.len(),
    })
}

/// The views of the top of the sidebar.
#[tauri::command(async)]
fn views(app: tauri::AppHandle, core: tauri::State<Core>) -> Result<Vec<ViewDto>, Failure> {
    views::views(&*core.store(&app)?)
}

#[tauri::command(async)]
fn set_view_order(
    app: tauri::AppHandle,
    core: tauri::State<Core>,
    ids: Vec<String>,
) -> Result<(), Failure> {
    views::set_view_order(&*core.store(&app)?, &ids)
}

/// The mailboxes of each account, for the sidebar groups.
#[tauri::command(async)]
fn account_mailboxes(
    app: tauri::AppHandle,
    core: tauri::State<Core>,
) -> Result<Vec<AccountBoxes>, Failure> {
    account_boxes(&*core.store(&app)?)
}

#[tauri::command(async)]
fn set_account_order(
    app: tauri::AppHandle,
    core: tauri::State<Core>,
    emails: Vec<String>,
) -> Result<(), Failure> {
    views::set_account_order(&*core.store(&app)?, &emails)
}

/// The views that are not in the sidebar.
#[tauri::command(async)]
fn hidden_views(app: tauri::AppHandle, core: tauri::State<Core>) -> Result<Vec<String>, Failure> {
    views::hidden_views(&*core.store(&app)?)
}

#[tauri::command(async)]
fn set_hidden_views(
    app: tauri::AppHandle,
    core: tauri::State<Core>,
    ids: Vec<String>,
) -> Result<(), Failure> {
    views::set_hidden_views(&*core.store(&app)?, &ids)
}

/// A page of conversations of a view, in the order kept for it; the pinned ones come only with the
/// first page, unless the list starts further down, at `start`.
#[tauri::command(async)]
fn threads(
    app: tauri::AppHandle,
    core: tauri::State<Core>,
    view: String,
    offset: usize,
    unread: bool,
    attachments: bool,
    start: Option<i64>,
) -> Result<ThreadsPage, Failure> {
    let store = core.store(&app)?;
    let scope = &view_scope(&*store, &view)?;
    let sort = sort_of(&*store, &view)?;
    let listing = &Listing {
        by: sort.by.into(),
        reversed: sort.reversed,
        unread,
        attachments,
        start,
    };
    let pinned = if offset == 0 && start.is_none() {
        store.pinned_threads(scope, listing)?
    } else {
        vec![]
    };
    let threads = store.threads(scope, listing, PAGE, offset)?;
    Ok(ThreadsPage {
        total: store.message_count(scope, listing)?,
        sort,
        pinned: thread_dtos(&*store, &pinned)?,
        more: threads.len() == PAGE,
        threads: thread_dtos(&*store, &threads)?,
    })
}

/// Keeps the order of a view.
#[tauri::command(async)]
fn set_sort(
    app: tauri::AppHandle,
    core: tauri::State<Core>,
    view: String,
    sort: Sort,
) -> Result<(), Failure> {
    views::set_sort(&*core.store(&app)?, view, sort)
}

/// Ids come from the window: not empty, bounded and without control characters.
fn plain_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 320 && !id.chars().any(char::is_control)
}

/// The messages of a conversation, oldest first, with the bodies kept locally. Nothing is fetched:
/// a message whose body is not kept shows its header and extract (downloading needs a session).
#[tauri::command(async)]
fn thread(
    app: tauri::AppHandle,
    core: tauri::State<Core>,
    account: String,
    id: String,
    place: Option<Place>,
) -> Result<Vec<MessageDto>, Failure> {
    if !plain_id(&account) || !plain_id(&id) {
        return Err("badConversation".into());
    }
    let store = core.store(&app)?;
    let headers = store.thread(&AccountId(account), &id, place.map(Place::role))?;
    let logos = Checked::load(&*store)?;
    headers
        .iter()
        .map(|h| {
            let body = store.body(&h.key)?;
            let mut dto = message_dto(h, body.as_ref(), false);
            dto.kind = nido_app::senders::kind(&*store, h)?;
            dto.photo = photos::photo_of(&*store, h)?;
            dto.logo = logos.logo(h, session::now());
            Ok(dto)
        })
        .collect()
}

/// One message with its body: the kept copy or, the first time, downloaded without attachments.
#[tauri::command]
async fn message_body(
    app: tauri::AppHandle,
    core: tauri::State<'_, Core>,
    account: String,
    id: String,
    images: bool,
) -> Result<MessageDto, Failure> {
    if !plain_id(&account) || !plain_id(&id) {
        return Err("badMessage".into());
    }
    let store = core.store(&app)?;
    let backend = session::backend_of(&store, &account)?;
    let key = MessageKey {
        account: AccountId(account),
        id,
    };
    let message = nido_app::read::read_message(&backend, &*store, &key).await?;
    // The local header has the current flags; a message only known to the server has its own.
    let mut header = store
        .header(&key)?
        .unwrap_or_else(|| message.header.clone());
    if header.reply_to.is_none() {
        header.reply_to.clone_from(&message.header.reply_to);
    }
    let mut dto = message_dto(&header, Some(&message), images);
    dto.kind = nido_app::senders::kind(&*store, &header)?;
    dto.photo = photos::photo_of(&*store, &header)?;
    dto.logo = Checked::load(&*store)?.logo(&header, session::now());
    Ok(dto)
}

/// Who the replies to a message go to, asking the server. For those kept before nido noted it.
/// shortcut: the answer is not kept, so each reply to one asks again. Keep it if that is noticed.
#[tauri::command]
async fn reply_recipients(
    app: tauri::AppHandle,
    core: tauri::State<'_, Core>,
    account: String,
    id: String,
) -> Result<views::ReplyDto, Failure> {
    if !plain_id(&account) || !plain_id(&id) {
        return Err("badMessage".into());
    }
    let backend = session::backend_of(&*core.store(&app)?, &account)?;
    let key = MessageKey {
        account: AccountId(account),
        id,
    };
    Ok(views::reply_dto(&backend.fetch_body(&key).await?.header))
}

#[tauri::command]
async fn act(
    app: tauri::AppHandle,
    core: tauri::State<'_, Core>,
    account: String,
    id: String,
    action: actions::Action,
    place: Option<Place>,
) -> Result<bool, Failure> {
    if !plain_id(&account) || !plain_id(&id) {
        return Err("badConversation".into());
    }
    let store = core.store(&app)?;
    actions::act(&store, account, &id, action, place).await
}

#[tauri::command(async)]
fn move_targets(
    app: tauri::AppHandle,
    core: tauri::State<Core>,
    account: String,
) -> Result<Vec<actions::MailboxDto>, Failure> {
    actions::move_targets(&*core.store(&app)?, account)
}

/// The person's labels, with how many of the conversations `ids` carry each one.
#[tauri::command(async)]
fn thread_labels(
    app: tauri::AppHandle,
    core: tauri::State<Core>,
    account: String,
    ids: Vec<String>,
    place: Option<Place>,
) -> Result<actions::ThreadLabels, Failure> {
    if !plain_id(&account) || !ids.iter().all(|id| plain_id(id)) {
        return Err("badConversation".into());
    }
    actions::thread_labels(&*core.store(&app)?, account, &ids, place)
}

/// Makes a label and returns its id.
#[tauri::command]
async fn create_label(
    app: tauri::AppHandle,
    core: tauri::State<'_, Core>,
    account: String,
    name: String,
) -> Result<String, Failure> {
    actions::create_label(&*core.store(&app)?, account, &name).await
}

/// Paints the label of a view, with one of the colours `account_boxes` offers.
#[tauri::command]
async fn color_label(
    app: tauri::AppHandle,
    core: tauri::State<'_, Core>,
    view: String,
    color: String,
) -> Result<(), Failure> {
    actions::color_label(&*core.store(&app)?, &view, &color).await
}

/// Gives another name to the label of a view.
#[tauri::command]
async fn rename_label(
    app: tauri::AppHandle,
    core: tauri::State<'_, Core>,
    view: String,
    name: String,
) -> Result<(), Failure> {
    actions::rename_label(&*core.store(&app)?, &view, &name).await
}

/// Deletes the label of a view, not its messages.
#[tauri::command]
async fn delete_label(
    app: tauri::AppHandle,
    core: tauri::State<'_, Core>,
    view: String,
) -> Result<(), Failure> {
    actions::delete_label(&*core.store(&app)?, &view).await
}

/// Brings the photos of the contacts of every account, or deletes them. Returns the accounts that
/// did not give permission.
#[tauri::command]
async fn show_photos(
    app: tauri::AppHandle,
    core: tauri::State<'_, Core>,
    on: bool,
) -> Result<Vec<String>, Failure> {
    let store = core.store(&app)?;
    photos::show(&store, on).await
}

#[tauri::command]
async fn search(
    app: tauri::AppHandle,
    core: tauri::State<'_, Core>,
    query: String,
    remote: bool,
) -> Result<actions::SearchDto, Failure> {
    let store = core.store(&app)?;
    actions::search(&store, &query, remote).await
}

/// Only web and mail addresses without embedded credentials leave the app.
fn openable(url: &str) -> Option<tauri::Url> {
    let url = tauri::Url::parse(url).ok()?;
    let allowed = matches!(url.scheme(), "http" | "https" | "mailto");
    (allowed && url.username().is_empty() && url.password().is_none()).then_some(url)
}

/// Opens a link of a message in the system browser. The window asks the person first.
#[tauri::command(async)]
fn open_link(url: String) -> Result<(), Failure> {
    let url = openable(&url).ok_or("badLink")?;
    tauri_plugin_opener::open_url(url.as_str(), None::<&str>).map_err(|_| "linkNotOpened".into())
}

/// Windows does not let an app make itself the default: this opens the page where the person does it.
#[tauri::command(async)]
fn open_default_apps() -> Result<(), Failure> {
    #[cfg(windows)]
    return tauri_plugin_opener::open_url(
        "ms-settings:defaultapps?registeredAppUser=Nido",
        None::<&str>,
    )
    .map_err(|_| "linkNotOpened".into());
    #[cfg(not(windows))]
    Err("linkNotOpened".into())
}

/// The language of the window, for what is written outside it.
fn language_of(code: &str) -> Language {
    if code == "es" {
        Language::Spanish
    } else {
        Language::English
    }
}

#[tauri::command]
async fn send(
    app: tauri::AppHandle,
    core: tauri::State<'_, Core>,
    draft: compose::Draft,
    saved: Option<String>,
    replaces: Option<i64>,
    hold: bool,
    language: String,
) -> Result<outbox::Fate, Failure> {
    let store = core.store(&app)?;
    compose::send(
        &store,
        draft,
        saved.as_deref(),
        replaces,
        hold,
        language_of(&language),
    )
    .await
}

/// The mail waiting to be sent.
#[tauri::command(async)]
fn outbox(
    app: tauri::AppHandle,
    core: tauri::State<Core>,
) -> Result<Vec<outbox::WaitingDto>, Failure> {
    outbox::list(&*core.store(&app)?)
}

#[tauri::command]
async fn deliver_outbox(
    app: tauri::AppHandle,
    core: tauri::State<'_, Core>,
) -> Result<outbox::Delivered, Failure> {
    let store = core.store(&app)?;
    outbox::deliver(&store).await
}

/// The window calls `deliver_outbox` afterwards.
#[tauri::command]
async fn release_queued(
    app: tauri::AppHandle,
    core: tauri::State<'_, Core>,
    id: i64,
) -> Result<(), Failure> {
    let store = core.store(&app)?;
    outbox::release(&store, id).await
}

#[tauri::command]
async fn edit_queued(
    app: tauri::AppHandle,
    core: tauri::State<'_, Core>,
    id: i64,
) -> Result<compose::OpenDraft, Failure> {
    let store = core.store(&app)?;
    outbox::edit(&store, id).await
}

#[tauri::command]
async fn discard_queued(
    app: tauri::AppHandle,
    core: tauri::State<'_, Core>,
    id: i64,
    draft: bool,
) -> Result<(), Failure> {
    let store = core.store(&app)?;
    outbox::discard(&store, id, draft).await
}

#[tauri::command]
async fn save_draft(
    app: tauri::AppHandle,
    core: tauri::State<'_, Core>,
    draft: compose::Draft,
    saved: Option<String>,
    language: String,
) -> Result<String, Failure> {
    let store = core.store(&app)?;
    compose::save_draft(&store, draft, saved.as_deref(), language_of(&language)).await
}

#[tauri::command]
async fn delete_draft(
    app: tauri::AppHandle,
    core: tauri::State<'_, Core>,
    account: String,
    id: String,
) -> Result<(), Failure> {
    let store = core.store(&app)?;
    compose::delete_draft(&store, &account, &id).await
}

/// The draft a message belongs to, to go on writing it. `id` is the one of the message.
#[tauri::command]
async fn open_draft(
    app: tauri::AppHandle,
    core: tauri::State<'_, Core>,
    account: String,
    id: String,
) -> Result<compose::OpenDraft, Failure> {
    if !plain_id(&account) || !plain_id(&id) {
        return Err("badMessage".into());
    }
    let store = core.store(&app)?;
    let key = MessageKey {
        account: AccountId(account),
        id,
    };
    compose::open_draft(&store, &key).await
}

/// Saves an attachment in the Downloads folder, or the whole message without an `index`, and
/// returns the file name.
#[tauri::command]
async fn save_attachment(
    app: tauri::AppHandle,
    core: tauri::State<'_, Core>,
    account: String,
    id: String,
    index: Option<usize>,
) -> Result<String, Failure> {
    if !plain_id(&account) || !plain_id(&id) {
        return Err("badMessage".into());
    }
    let store = core.store(&app)?;
    let dir = app.path().download_dir().map_err(|_| "noDownloads")?;
    let key = MessageKey {
        account: AccountId(account),
        id,
    };
    compose::save_attachment(&store, &key, index, &dir).await
}

#[tauri::command(async)]
fn remove_account(
    app: tauri::AppHandle,
    core: tauri::State<Core>,
    email: String,
) -> Result<(), Failure> {
    let store = core.store(&app)?;
    session::remove_account(&store, &email)?;
    prune_views(&*store)
}

#[tauri::command]
fn cancel_login() {
    session::cancel_login();
}

/// The addresses of the connected accounts.
#[tauri::command(async)]
fn accounts(app: tauri::AppHandle, core: tauri::State<Core>) -> Result<Vec<String>, Failure> {
    let accounts = core.store(&app)?.accounts()?;
    Ok(accounts.iter().map(|a| printable(&a.email)).collect())
}

/// The provider of each connected account, by its address, as the window names it.
#[tauri::command(async)]
fn account_providers(
    app: tauri::AppHandle,
    core: tauri::State<Core>,
) -> Result<std::collections::BTreeMap<String, String>, Failure> {
    let accounts = core.store(&app)?.accounts()?;
    Ok(accounts
        .iter()
        .map(|a| (printable(&a.email), session::provider_name(&a.provider)))
        .collect())
}

/// How many messages are saved of each account, by address: the advance of a download.
#[tauri::command(async)]
fn downloaded(
    app: tauri::AppHandle,
    core: tauri::State<Core>,
) -> Result<std::collections::BTreeMap<String, usize>, Failure> {
    let store = core.store(&app)?;
    let counts = store.message_counts()?;
    Ok(store
        .accounts()?
        .iter()
        .map(|a| {
            let n = counts
                .iter()
                .find(|(id, _)| *id == a.id)
                .map_or(0, |(_, n)| *n);
            (printable(&a.email), n)
        })
        .collect())
}

/// Addresses of an account that match what is typed in a recipient field.
#[tauri::command(async)]
fn contacts(
    app: tauri::AppHandle,
    core: tauri::State<Core>,
    account: String,
    text: String,
) -> Result<Vec<compose::Contact>, Failure> {
    compose::contacts(&*core.store(&app)?, &account, &text)
}

/// The signatures of an account, in the order they were made.
#[tauri::command(async)]
fn signatures(
    app: tauri::AppHandle,
    core: tauri::State<Core>,
    account: String,
) -> Result<Vec<signatures::SignatureDto>, Failure> {
    signatures::list(&*core.store(&app)?, &account)
}

/// `id`: `None` makes a new one. Returns its id.
#[tauri::command(async)]
fn save_signature(
    app: tauri::AppHandle,
    core: tauri::State<Core>,
    account: String,
    id: Option<i64>,
    name: String,
    html: String,
) -> Result<i64, Failure> {
    signatures::save(&*core.store(&app)?, &account, id, &name, &html)
}

/// The picture of a signature, if it has one.
#[tauri::command(async)]
fn signature_image(
    app: tauri::AppHandle,
    core: tauri::State<Core>,
    account: String,
    id: i64,
) -> Result<Option<signatures::ImageDto>, Failure> {
    signatures::image(&*core.store(&app)?, &account, id)
}

/// `data`: the file in base64, which is checked here; `None` takes the picture away.
#[tauri::command(async)]
fn set_signature_image(
    app: tauri::AppHandle,
    core: tauri::State<Core>,
    account: String,
    id: i64,
    data: Option<String>,
) -> Result<(), Failure> {
    signatures::set_image(&*core.store(&app)?, &account, id, data.as_deref())
}

/// The designs of signature of an account, in the order they were made.
#[tauri::command(async)]
fn signature_templates(
    app: tauri::AppHandle,
    core: tauri::State<Core>,
    account: String,
) -> Result<Vec<signatures::TemplateDto>, Failure> {
    signatures::templates(&*core.store(&app)?, &account)
}

/// Returns the id of the new design.
#[tauri::command(async)]
fn save_signature_template(
    app: tauri::AppHandle,
    core: tauri::State<Core>,
    account: String,
    name: String,
    html: String,
) -> Result<i64, Failure> {
    signatures::save_template(&*core.store(&app)?, &account, &name, &html)
}

#[tauri::command(async)]
fn delete_signature_template(
    app: tauri::AppHandle,
    core: tauri::State<Core>,
    account: String,
    id: i64,
) -> Result<(), Failure> {
    signatures::delete_template(&*core.store(&app)?, &account, id)
}

#[tauri::command(async)]
fn delete_signature(
    app: tauri::AppHandle,
    core: tauri::State<Core>,
    account: String,
    id: i64,
) -> Result<(), Failure> {
    signatures::delete(&*core.store(&app)?, &account, id)
}

/// `id`: `None` leaves the account without a default.
#[tauri::command(async)]
fn set_default_signature(
    app: tauri::AppHandle,
    core: tauri::State<Core>,
    account: String,
    id: Option<i64>,
) -> Result<(), Failure> {
    signatures::set_default(&*core.store(&app)?, &account, id)
}

/// The name that goes with the address on what an account sends; empty if it has none.
#[tauri::command(async)]
fn sender_name(
    app: tauri::AppHandle,
    core: tauri::State<Core>,
    account: String,
) -> Result<String, Failure> {
    compose::sender_name(&*core.store(&app)?, &account)
}

/// Returns the name as it was kept.
#[tauri::command(async)]
fn set_sender_name(
    app: tauri::AppHandle,
    core: tauri::State<Core>,
    account: String,
    name: String,
) -> Result<String, Failure> {
    compose::set_sender_name(&*core.store(&app)?, &account, &name)
}

/// Signs in with Gmail (opens the system browser). The window calls `sync` afterwards.
#[tauri::command]
async fn add_account(
    app: tauri::AppHandle,
    core: tauri::State<'_, Core>,
    language: String,
) -> Result<String, Failure> {
    let store = core.store(&app)?;
    session::add_account(&store, language_of(&language)).await
}

/// Connects an account with an IMAP server. The window calls `sync` afterwards.
#[tauri::command]
async fn add_imap_account(
    app: tauri::AppHandle,
    core: tauri::State<'_, Core>,
    email: String,
    password: String,
    settings: nido_imap::ImapSettings,
) -> Result<String, Failure> {
    let store = core.store(&app)?;
    session::add_imap_account(&store, &email, password, settings).await
}

/// The providers an account can be connected with, for the window to offer.
#[tauri::command]
fn providers() -> Vec<session::ProviderDto> {
    session::providers()
}

#[tauri::command]
fn stop_sync() {
    session::stop_sync();
}

/// Syncs all the accounts. `connected` hears when the server answers. `false`: stopped with `stop_sync`.
#[tauri::command]
async fn sync(
    app: tauri::AppHandle,
    core: tauri::State<'_, Core>,
    connected: tauri::ipc::Channel<()>,
    notices: notices::Notices,
    language: String,
) -> Result<bool, Failure> {
    let store = core.store(&app)?;
    let kept = store.clone();
    background::remember(notices, language_of(&language));
    session::sync_all(
        &store,
        move || {
            // The window may be gone: nobody to tell.
            let _ = connected.send(());
        },
        move |new| notices::tell(&app, &kept, new, notices, language_of(&language)),
    )
    .await
}

/// The icon next to the clock: in the language of the window, or none.
#[tauri::command]
fn tray_icon(app: tauri::AppHandle, shown: bool, language: String) -> Result<(), Failure> {
    if !shown {
        tray::take_away(&app);
        return Ok(());
    }
    tray::put(&app, language_of(&language)).map_err(|_| "noTrayIcon".into())
}

/// Closes the window and goes on without it, from the icon next to the clock.
#[tauri::command]
fn go_background(app: tauri::AppHandle) {
    background::go(&app);
}

fn main() {
    tauri::Builder::default()
        // A second process would race to create the database key: focus the first window instead.
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            mailto::arrived(app, &app.state::<mailto::Waiting>(), &args);
            files::arrived(app, &args);
            tray::to_front(app);
        }))
        .plugin(navigation::guard())
        .manage(Core::default())
        .manage(spelling::Speller::default())
        .manage(mailto::Waiting::default())
        .manage(files::Waiting::default())
        .manage(files::Opened::default())
        .manage(print::Printing::default())
        .register_uri_scheme_protocol(print::SCHEME, print::document)
        .on_window_event(|window, event| {
            if window.label() == "main" && matches!(event, tauri::WindowEvent::Destroyed) {
                print::close_all(window.app_handle());
            }
        })
        .setup(|app| {
            // Started by the system to open a link or a file: the window asks for it once it is ready.
            let args: Vec<_> = std::env::args_os()
                .map(|a| a.to_string_lossy().into_owned())
                .collect();
            mailto::keep(&app.state::<mailto::Waiting>(), &args);
            files::arrived(app.handle(), &args);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            core_status,
            views,
            set_view_order,
            account_mailboxes,
            hidden_views,
            set_hidden_views,
            set_account_order,
            threads,
            thread,
            set_sort,
            message_body,
            reply_recipients,
            act,
            move_targets,
            thread_labels,
            create_label,
            color_label,
            rename_label,
            delete_label,
            search,
            show_photos,
            open_link,
            open_default_apps,
            mailto::take_mailto,
            files::take_file,
            files::file_pictures,
            files::save_from_file,
            print::print_open,
            print::print_preview,
            print::print_page,
            print::print_send,
            print::print_close,
            cancel_login,
            send,
            save_draft,
            delete_draft,
            open_draft,
            save_attachment,
            remove_account,
            accounts,
            contacts,
            signatures,
            save_signature,
            signature_image,
            set_signature_image,
            signature_templates,
            save_signature_template,
            delete_signature_template,
            delete_signature,
            set_default_signature,
            sender_name,
            set_sender_name,
            add_account,
            add_imap_account,
            providers,
            account_providers,
            downloaded,
            sync,
            stop_sync,
            tray_icon,
            go_background,
            outbox,
            deliver_outbox,
            release_queued,
            edit_queued,
            discard_queued,
            spelling::check_spelling,
            spelling::suggest_spelling,
            spelling::correct_spelling,
            spelling::add_word,
            spelling::dictionaries,
            spelling::download_dictionary,
            spelling::remove_dictionary
        ])
        .build(tauri::generate_context!())
        .expect("error while building nido")
        .run(|_, event| {
            if let tauri::RunEvent::ExitRequested {
                code: None, api, ..
            } = event
                && background::keeps_running()
            {
                api.prevent_exit();
            }
        });
}

#[cfg(test)]
mod tests {
    use super::{openable, plain_id};

    /// A command that is registered but not declared in `build.rs` and allowed in the capabilities
    /// is refused by Tauri at run time, and nothing in the build says so.
    #[test]
    fn every_command_is_declared_and_allowed_to_the_window() {
        let source = include_str!("main.rs");
        let handler = source
            .split("generate_handler![")
            .nth(1)
            .and_then(|rest| rest.split(']').next())
            .expect("the handler list");
        let commands: Vec<&str> = handler
            .lines()
            .map(|l| l.trim().trim_end_matches(','))
            .filter(|l| !l.is_empty() && !l.starts_with("//"))
            .collect();
        assert!(commands.len() > 40, "{commands:?}");
        let build = include_str!("../build.rs");
        let capabilities = include_str!("../capabilities/default.json");
        for command in commands {
            let command = command.rsplit("::").next().unwrap_or(command);
            assert!(
                build.contains(&format!("\"{command}\"")),
                "{command} is not in build.rs"
            );
            let permission = format!("\"allow-{}\"", command.replace('_', "-"));
            assert!(
                capabilities.contains(&permission),
                "{command} is not allowed in the capabilities"
            );
        }
    }

    #[test]
    fn only_web_and_mail_links_are_opened() {
        assert!(openable("https://example.com/a").is_some());
        assert!(openable("mailto:a@example.com").is_some());
        for bad in [
            "file:///c:/x",
            "javascript:alert(1)",
            "ms-msdt:x",
            "https://bank.com@evil.com",
            "nope",
        ] {
            assert!(openable(bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn only_plain_bounded_ids_reach_the_store() {
        assert!(plain_id("a@b.com") && plain_id("18c3f0a9b2d4e5f6"));
        assert!(!plain_id("") && !plain_id("a\nb") && !plain_id(&"x".repeat(321)));
    }
}
