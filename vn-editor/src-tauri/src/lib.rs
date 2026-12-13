//! VN-Maker editor host: Tauri commands over `vn-core`.

pub mod commands;
pub mod project;

use commands::AppState;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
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
            commands::validate_project,
            commands::dialog_pick_folder,
            commands::dialog_pick_import_files,
            commands::dialog_pick_save_folder,
        ])
        .run(tauri::generate_context!())
        .expect("error while running the VN-Maker editor");
}
