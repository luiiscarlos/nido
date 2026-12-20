//! Notices of new mail on the desktop, while nido is open but not in front.

use nido_app::arrivals::notice;
use nido_domain::model::{Language, MessageHeader};
use serde::Deserialize;
use tauri::{AppHandle, Manager};

/// What a notice says: who writes and the subject, only that there is mail, or no notices.
#[derive(Deserialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Notices {
    Full,
    Plain,
    Off,
}

pub fn tell(app: &AppHandle, new: &[MessageHeader], notices: Notices, language: Language) {
    let in_front = app
        .get_webview_window("main")
        .is_some_and(|w| w.is_focused().unwrap_or(false));
    if notices == Notices::Off || in_front {
        return;
    }
    if let Some((title, text)) = notice(new, notices == Notices::Full, language) {
        show(app, &title, &text);
    }
}

#[cfg(windows)]
fn show(app: &AppHandle, title: &str, text: &str) {
    use tauri_winrt_notification::Toast;
    // Windows only shows notices of installed apps, by the id the installer gives to the shortcut.
    let id = if tauri::is_dev() {
        Toast::POWERSHELL_APP_ID
    } else {
        &app.config().identifier
    };
    let mut toast = Toast::new(id).title(title);
    if !text.is_empty() {
        toast = toast.text1(text);
    }
    let app = app.clone();
    // Best effort: the mail is in the list all the same.
    let _ = toast
        .on_activated(move |_| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
            Ok(())
        })
        .show();
}

// shortcut: only Windows, the one system nido is released for. Add the others with their installer.
#[cfg(not(windows))]
fn show(_: &AppHandle, _: &str, _: &str) {}
