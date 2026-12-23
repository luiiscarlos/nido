//! Notices of new mail on the desktop, while nido is open but not in front.

use std::sync::Arc;

use nido_app::arrivals::notice;
use nido_domain::model::{Change, Language, MessageHeader, MessageKey};
use nido_store::Store;
use serde::Deserialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::failure::Failure;
use crate::session::backend_of;
use crate::tray::to_front;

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

/// The buttons of a notice, as (text, what it does). Several messages are not thrown away at once:
/// the notice does not show them all.
fn buttons(messages: usize, language: Language) -> Vec<(&'static str, &'static str)> {
    let (read, trash, close) = match language {
        Language::Spanish => ("Marcar como leído", "Mover a la papelera", "Cerrar"),
        Language::English => ("Mark as read", "Move to trash", "Close"),
    };
    let mut all = vec![(read, READ), (trash, TRASH), (close, CLOSE)];
    all.retain(|(_, does)| messages == 1 || *does != TRASH);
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
    let keys: Vec<MessageKey> = new.iter().map(|h| h.key.clone()).collect();
    let buttons = buttons(keys.len(), language);
    let (handle, store) = (app.clone(), store.clone());
    let pressed = move |does: &str| {
        let trash = match does {
            READ => false,
            TRASH => true,
            CLOSE => return,
            _ => return to_front(&handle),
        };
        let (app, store, keys) = (handle.clone(), store.clone(), keys.clone());
        tauri::async_runtime::spawn(async move {
            let mut failed = false;
            for key in &keys {
                failed |= change(&store, key, trash).await.is_err();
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

/// To the trash, or marked as read. Only that message: the notice does not show the rest of its
/// conversation, and whoever writes can put a message in one.
async fn change(store: &Store, key: &MessageKey, trash: bool) -> Result<bool, Failure> {
    let backend = backend_of(store, &key.account.0)?;
    let done = if trash {
        nido_app::actions::trash(&backend, store, key).await
    } else {
        let read = Change {
            seen: Some(true),
            ..Change::default()
        };
        nido_app::actions::modify(&backend, store, key, &read).await
    };
    Ok(done?)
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

#[cfg(target_os = "linux")]
fn show(
    _: &AppHandle,
    title: &str,
    text: &str,
    buttons: &[(&str, &str)],
    pressed: impl Fn(&str) + Send + 'static,
) {
    let mut notice = notify_rust::Notification::new();
    notice.appname("Nido").icon("nido-desktop").summary(title);
    // The desktop reads the text as markup, and whoever writes the mail chooses it.
    notice.body(&text.replace('&', "&amp;").replace('<', "&lt;"));
    notice.action("default", "nido");
    for (text, does) in buttons {
        notice.action(does, text);
    }
    // It waits until the notice is pressed or goes away.
    std::thread::spawn(move || {
        // Best effort: the mail is in the list all the same.
        if let Ok(shown) = notice.show() {
            shown.wait_for_action(|does| match does {
                "__closed" => {}
                "default" => pressed(""),
                _ => pressed(does),
            });
        }
    });
}

#[cfg(not(any(windows, target_os = "linux")))]
fn show(_: &AppHandle, _: &str, _: &str, _: &[(&str, &str)], _: impl Fn(&str) + Send + 'static) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_one_message_can_be_thrown_away_from_a_notice() {
        let does = |messages| -> Vec<_> {
            let all = buttons(messages, Language::English);
            all.into_iter().map(|(_, does)| does).collect()
        };
        assert_eq!(does(1), [READ, TRASH, CLOSE]);
        assert_eq!(does(2), [READ, CLOSE]);
    }
}
