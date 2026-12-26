//! Nido without a window: closing it to the icon next to the clock destroys the webview, which is
//! most of the memory, and this loop goes on syncing, sending and telling of new mail.

use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use nido_domain::model::{Held, Language};
use nido_domain::ports::Outbox;
use tauri::{AppHandle, Manager, WebviewWindowBuilder};

use crate::notices::{self, Notices};
use crate::{Core, outbox, session};

const EVERY: Duration = Duration::from_secs(60);

/// True from the moment the window is destroyed on purpose until it is opened again: the app must
/// not exit meanwhile.
static ACTIVE: AtomicBool = AtomicBool::new(false);
static LOOPING: AtomicBool = AtomicBool::new(false);

/// What the window last asked for, since nobody can be asked now. Notices stay off until it syncs once.
static SETTINGS: Mutex<(Notices, Language)> = Mutex::new((Notices::Off, Language::English));

pub fn remember(notices: Notices, language: Language) {
    *SETTINGS.lock().unwrap_or_else(|e| e.into_inner()) = (notices, language);
}

/// `ExitRequested` without a code is the last window going: keep the app if that was on purpose.
pub fn keeps_running() -> bool {
    ACTIVE.load(Ordering::Acquire)
}

/// Destroys the window and goes on without it.
pub fn go(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    ACTIVE.store(true, Ordering::Release);
    if window.destroy().is_err() {
        ACTIVE.store(false, Ordering::Release);
        return;
    }
    if !LOOPING.swap(true, Ordering::AcqRel) {
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            // Never ends: it only idles while a window is open.
            loop {
                tokio::time::sleep(EVERY).await;
                if ACTIVE.load(Ordering::Acquire) {
                    round(&app).await;
                }
            }
        });
    }
}

/// One pass: what a window does every minute.
async fn round(app: &AppHandle) {
    let Ok(store) = app.state::<Core>().store(app) else {
        return;
    };
    let (notices, language) = *SETTINGS.lock().unwrap_or_else(|e| e.into_inner());
    // Nobody is left to take back a message held for a few seconds.
    if let Ok(waiting) = store.waiting() {
        for w in waiting
            .iter()
            .filter(|w| w.delivery.held == Some(Held::Undo))
        {
            let _ = nido_app::outbox::release(&*store, w.id);
        }
    }
    let _ = outbox::deliver(&store).await;
    let (handle, kept) = (app.clone(), store.clone());
    let _ = session::sync_all(
        &store,
        || {},
        move |new| notices::tell(&handle, &kept, new, notices, language),
    )
    .await;
}

/// Brings the window back, or makes it again if it was destroyed.
pub fn open(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
        return;
    }
    ACTIVE.store(false, Ordering::Release);
    if let Some(config) = app.config().app.windows.first() {
        // Best effort: the icon is still there to try again.
        let _ = WebviewWindowBuilder::from_config(app, config).and_then(|b| b.build());
    }
}

/// Quits: with a window it decides (a draft may need saving); without one there is nothing to save.
pub fn quit(app: &AppHandle) {
    use tauri::Emitter;
    if app.get_webview_window("main").is_some() {
        let _ = app.emit("quit", ());
    } else {
        // Not in the middle of sending.
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            let _one = outbox::DELIVERING.lock().await;
            app.exit(0);
        });
    }
}
