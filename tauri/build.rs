fn main() {
    // Declare our commands so the window can only call these (see `capabilities/default.json`).
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "core_status",
            "views",
            "threads",
            "thread",
            "message_body",
            "accounts",
            "add_account",
            "sync",
        ]),
    ))
    .expect("failed to run tauri-build");
}
