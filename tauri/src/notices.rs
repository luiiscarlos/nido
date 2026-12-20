//! Notices of new mail on the desktop, while nido is open but not in front.

use std::collections::BTreeSet;
use std::sync::Arc;

use nido_app::arrivals::notice;
use nido_domain::model::{Language, MessageHeader};
use nido_store::Store;
use serde::Deserialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::actions::{Action, act};
use crate::failure::Failure;

/// What a notice says: who writes and the subject, only that there is mail, or no notices.
#[derive(Deserialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Notices {
    Full,
    Plain,
    Off,
}

const READ: &str = "read";
const TRASH: &str = "trash";
const CLOSE: &str = "close";

/// The buttons of a notice, as (text, what it does). Several conversations are not thrown away at
/// once: the notice does not show them all.
fn buttons(threads: usize, language: Language) -> Vec<(&'static str, &'static str)> {
    let (read, trash, close) = match language {
        Language::Spanish => ("Marcar como leído", "Mover a la papelera", "Cerrar"),
        Language::English => ("Mark as read", "Move to trash", "Close"),
    };
    let mut all = vec![(read, READ), (trash, TRASH), (close, CLOSE)];
    all.retain(|(_, does)| threads == 1 || *does != TRASH);
    all
}

pub fn tell(
    app: &AppHandle,
    store: &Arc<Store>,
    new: &[MessageHeader],
    notices: Notices,
    language: Language,
) {
    let in_front = app
        .get_webview_window("main")
        .is_some_and(|w| w.is_focused().unwrap_or(false));
    if notices == Notices::Off || in_front {
        return;
    }
    let Some((title, text)) = notice(new, notices == Notices::Full, language) else {
        return;
    };
    let threads: BTreeSet<(String, String)> = new
        .iter()
        .map(|h| {
            let thread = h.thread_id.as_ref().unwrap_or(&h.key.id);
            (h.key.account.0.clone(), thread.clone())
        })
        .collect();
    let buttons = buttons(threads.len(), language);
    let (handle, store) = (app.clone(), store.clone());
    let pressed = move |does: &str| {
        let action = match does {
            READ => || Action::Read,
            TRASH => || Action::Trash,
            CLOSE => return,
            _ => return to_front(&handle),
        };
        let (app, store, threads) = (handle.clone(), store.clone(), threads.clone());
        tauri::async_runtime::spawn(async move {
            let mut failed = false;
            for (account, thread) in threads {
                let done: Result<bool, Failure> =
                    act(&store, account, &thread, action(), None).await;
                failed |= done.is_err();
            }
            // The window may be gone: nobody to tell.
            let _ = app.emit("mail-changed", ());
            if failed {
                let title = match language {
                    Language::Spanish => "No se pudo hacer el cambio",
                    Language::English => "The change could not be made",
                };
                let handle = app.clone();
                show(&app, title, "", &[], move |_| to_front(&handle));
            }
        });
    };
    show(app, &title, &text, &buttons, pressed);
}

fn to_front(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// `pressed` gets what the button does, or nothing if it was the notice itself.
#[cfg(windows)]
fn show(
    app: &AppHandle,
    title: &str,
    text: &str,
    buttons: &[(&str, &str)],
    pressed: impl Fn(&str) + Send + 'static,
) {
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
    for (text, does) in buttons {
        toast = toast.add_button(text, does);
    }
    // Best effort: the mail is in the list all the same.
    let _ = toast
        .on_activated(move |does| {
            pressed(does.as_deref().unwrap_or(""));
            Ok(())
        })
        .show();
}

// shortcut: only Windows, the one system nido is released for. Add the others with their installer.
#[cfg(not(windows))]
fn show(_: &AppHandle, _: &str, _: &str, _: &[(&str, &str)], _: impl Fn(&str) + Send + 'static) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_one_conversation_can_be_thrown_away_from_a_notice() {
        let does = |threads| -> Vec<_> {
            let all = buttons(threads, Language::English);
            all.into_iter().map(|(_, does)| does).collect()
        };
        assert_eq!(does(1), [READ, TRASH, CLOSE]);
        assert_eq!(does(2), [READ, CLOSE]);
    }
}
