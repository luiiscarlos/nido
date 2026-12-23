//! The icon next to the clock, for when the window closes but nido goes on receiving mail.

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager};

use nido_domain::model::Language;

const ID: &str = "nido";

/// Brings the window back, wherever it is.
pub fn to_front(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// Puts the icon, or changes the language of the one there is.
pub fn put(app: &AppHandle, language: Language) -> tauri::Result<()> {
    let (open, quit) = match language {
        Language::Spanish => ("Abrir nido", "Salir de nido"),
        Language::English => ("Open nido", "Quit nido"),
    };
    let open = MenuItem::with_id(app, "open", open, true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", quit, true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit])?;
    if let Some(tray) = app.tray_by_id(ID) {
        return tray.set_menu(Some(menu));
    }
    let mut tray = TrayIconBuilder::with_id(ID)
        .tooltip("nido")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => to_front(app),
            // The window closes itself: it may have a draft to save first.
            "quit" => {
                let _ = app.emit("quit", ());
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                to_front(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app).map(drop)
}

pub fn take_away(app: &AppHandle) {
    app.remove_tray_by_id(ID);
}
