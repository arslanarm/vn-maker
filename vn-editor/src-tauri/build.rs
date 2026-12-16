const COMMANDS: &[&str] = &[
    "editor_info",
    "audio_preview_support",
    "recent_projects",
    "recent_remove",
    "project_create",
    "project_open",
    "project_save",
    "project_reveal",
    "recovery_read",
    "recovery_write",
    "recovery_clear",
    "assets_list",
    "assets_import",
    "assets_delete",
    "assets_rename",
    "asset_preview",
    "validate_project",
    "preview_start",
    "preview_stuck",
    "preview_error",
    "preview_warning",
    "export_targets",
    "font_status",
    "export_project",
    "export_reveal",
    "build_templates",
    "dialog_pick_folder",
    "dialog_pick_import_files",
    "dialog_pick_save_folder",
    "style_save",
    "style_import",
    "bundled_style_presets",
];

fn main() {
    let attributes = tauri_build::Attributes::new()
        .app_manifest(tauri_build::AppManifest::new().commands(COMMANDS));
    tauri_build::try_build(attributes).expect("failed to run tauri-build");
}
