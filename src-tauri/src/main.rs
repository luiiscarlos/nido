// No console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use nido_domain::ports::MessageStore;
use nido_store::Store;
use serde::Serialize;
use tauri::Manager;

/// Local database; `NIDO_DB` overrides it (same variable as the CLI).
const DB_ENV: &str = "NIDO_DB";

#[derive(Serialize)]
struct CoreStatus {
    version: &'static str,
    accounts: usize,
}

/// Thin entry point: it only assembles the core. The error text has no personal data (see `Error`).
// `async`: it opens the database and asks the keyring, so it must not block the main thread.
#[tauri::command(async)]
fn core_status(app: tauri::AppHandle) -> Result<CoreStatus, String> {
    let path = match std::env::var_os(DB_ENV) {
        Some(path) => path.into(),
        None => {
            let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
            std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            dir.join("nido.db")
        }
    };
    let key = nido_auth::secrets::database_key().map_err(|e| e.to_string())?;
    let accounts = Store::open(&path, &key)
        .and_then(|store| store.accounts())
        .map_err(|e| e.to_string())?;
    Ok(CoreStatus {
        version: env!("CARGO_PKG_VERSION"),
        accounts: accounts.len(),
    })
}

fn main() {
    tauri::Builder::default()
        // A second process would race to create the database key: focus the first window instead.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_focus();
            }
        }))
        .invoke_handler(tauri::generate_handler![core_status])
        .run(tauri::generate_context!())
        .expect("error while running nido");
}
