//! VN-Maker editor host: Tauri commands over `vn-core`.

pub mod assets;
pub mod commands;
pub mod export;
pub mod preview;
pub mod project;

use commands::AppState;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .register_uri_scheme_protocol("vnprev", |_app, request| {
            let cache = commands::data_dir().join("preview");
            preview::response(&cache, request.uri().path())
        })
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            commands::editor_info,
            commands::recent_projects,
            commands::recent_remove,
            commands::project_create,
            commands::project_open,
            commands::project_save,
            commands::project_reveal,
            commands::assets_list,
            commands::assets_import,
            commands::assets_delete,
            commands::assets_rename,
            commands::asset_preview,
            commands::validate_project,
            commands::preview_start,
            commands::preview_stuck,
            commands::preview_error,
            commands::export_targets,
            commands::font_status,
            commands::export_project,
            commands::export_reveal,
            commands::dialog_pick_folder,
            commands::dialog_pick_import_files,
            commands::dialog_pick_save_folder,
        ])
        .run(tauri::generate_context!())
        .expect("error while running the VN-Maker editor");
}
