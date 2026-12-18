fn main() {
    // Declare our commands so the window can only call these (see `capabilities/default.json`).
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "core_status",
            "views",
            "set_view_order",
            "account_mailboxes",
            "hidden_views",
            "set_hidden_views",
            "threads",
            "thread",
            "set_sort",
            "message_body",
            "act",
            "move_targets",
            "thread_labels",
            "search",
            "open_link",
            "cancel_login",
            "stop_sync",
            "send",
            "save_draft",
            "delete_draft",
            "open_draft",
            "save_attachment",
            "remove_account",
            "accounts",
            "sender_name",
            "set_sender_name",
            "add_account",
            "sync",
        ]),
    ))
    .expect("failed to run tauri-build");
}
