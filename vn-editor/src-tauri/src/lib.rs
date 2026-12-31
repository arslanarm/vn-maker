//! VN-Maker editor host: Tauri commands over `vn-core`.
#![allow(clippy::result_large_err)]

pub mod asset_protocol;
pub mod assets;
pub mod audio_probe;
pub mod commands;
pub mod export;
pub mod fonts;
pub mod game_window;
pub mod input_order;
pub mod page_crash;
pub mod preview;
pub mod project;
pub mod recovery;
pub mod style_host;
pub mod templates;
pub mod tutorial;
pub mod window_close;

use commands::AppState;

/// Environment defaults applied before GTK/WebKitGTK is initialised on Linux.
///
/// WebKitGTK's DMA-BUF renderer aborts with `Gdk-Message: Error 71 (Protocol
/// error) dispatching to Wayland display.` on some Wayland setups (typically
/// with NVIDIA). Disabling it is the documented workaround and it is inert on
/// X11. A value the user already set (even `0`) always wins, so the workaround
/// can be turned off or changed without a rebuild.
#[cfg(target_os = "linux")]
fn linux_env_defaults(user_set: impl Fn(&str) -> bool) -> Vec<(&'static str, &'static str)> {
    let mut defaults = Vec::new();
    if !user_set("WEBKIT_DISABLE_DMABUF_RENDERER") {
        defaults.push(("WEBKIT_DISABLE_DMABUF_RENDERER", "1"));
    }
    defaults
}

fn apply_linux_env_defaults() {
    #[cfg(target_os = "linux")]
    for (key, value) in linux_env_defaults(|key| std::env::var_os(key).is_some()) {
        std::env::set_var(key, value);
    }
}

/// No browser menu ("Reload" closed the project) and no keys that load the page
/// again: in every frame of every window, the preview's and the game's too.
fn not_a_browser<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::<R>::new("not-a-browser")
        .js_init_script_on_all_frames(include_str!("../../ui/src/notABrowser.js"))
        .build()
}

/// For `scripts/key-order.py`, in debug builds only: every key takes the page
/// `VN_EDITOR_SLOW_KEYS` milliseconds.
#[cfg(target_os = "linux")]
fn slow_keys() -> String {
    let slow = std::env::var("VN_EDITOR_SLOW_KEYS").ok();
    match slow.and_then(|ms| ms.parse::<u32>().ok()) {
        Some(ms) if cfg!(debug_assertions) => format!(
            "addEventListener('keydown', () => {{ for (const end = performance.now() + {ms}; performance.now() < end;); }}, true);"
        ),
        _ => String::new(),
    }
}

/// For the same script: the editor as it was without `input_order`.
#[cfg(target_os = "linux")]
fn keeps_order() -> bool {
    !cfg!(debug_assertions) || std::env::var_os("VN_EDITOR_ANY_KEY_ORDER").is_none()
}

/// A click never overtakes the keys pressed before it (see `input_order`).
#[cfg(target_os = "linux")]
fn input_in_order<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    let script = input_order::COUNT_INPUT.to_string() + &slow_keys();
    tauri::plugin::Builder::<R>::new("input-in-order")
        .js_init_script(script)
        .build()
}

pub fn run() {
    apply_linux_env_defaults();
    page_crash::skip_core_dumps();
    audio_probe::apply_appimage_registry();
    let builder = tauri::Builder::default();
    #[cfg(target_os = "linux")]
    let builder = builder.plugin(input_in_order());
    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(not_a_browser())
        .register_uri_scheme_protocol("vnprev", |_app, request| {
            preview::response_for(&commands::data_dir(), request.uri().path())
        })
        .register_asynchronous_uri_scheme_protocol("vnasset", |app, request, responder| {
            asset_protocol::spawn_response(app.app_handle(), request, responder)
        })
        .setup(|app| {
            if let Ok(resources) = tauri::Manager::path(app).resource_dir() {
                fonts::set_resource_dir(&resources);
            }
            #[cfg(debug_assertions)]
            {
                let result = templates::for_app(app.handle());
                match &result.path {
                    Some(path) => eprintln!("[vn-editor] player templates: {}", path.display()),
                    None => eprintln!(
                        "[vn-editor] player templates: missing (checked: {})",
                        result
                            .checked
                            .iter()
                            .map(|path| path.display().to_string())
                            .collect::<Vec<_>>()
                            .join(", ")
                    ),
                }
            }
            let data_dir = commands::data_dir();
            let _ = std::fs::remove_dir_all(data_dir.join("preview-still"));
            recovery::prune_stale_recoveries(&data_dir, recovery::now_ms());
            page_crash::watch(app.handle())?;
            #[cfg(target_os = "linux")]
            if let Some(window) =
                tauri::Manager::get_webview_window(app, "main").filter(|_| keeps_order())
            {
                window.with_webview(|webview| input_order::keep(&webview.inner()))?;
            }
            Ok(())
        })
        .manage(AppState::default())
        .manage(page_crash::PageCrash::default())
        .manage(window_close::WindowClose::default())
        .on_window_event(|window, event| {
            window_close::on_window_event(window, event);
            game_window::on_window_event(window, event);
        })
        .invoke_handler(tauri::generate_handler![
            commands::editor_info,
            commands::audio_preview_support,
            commands::recent_projects,
            commands::recent_remove,
            commands::project_create,
            commands::default_projects_dir,
            commands::project_open,
            commands::project_close,
            commands::preview_close,
            commands::project_save,
            commands::project_reveal,
            commands::recovery_read,
            commands::recovery_write,
            commands::recovery_clear,
            commands::recovery_set_aside,
            commands::recovery_drop_aside,
            page_crash::window_restarted,
            page_crash::window_restart,
            page_crash::editor_close,
            window_close::window_close_watch,
            window_close::window_close_heard,
            window_close::window_show,
            commands::assets_list,
            commands::assets_import,
            commands::font_file,
            commands::font_check,
            commands::font_add,
            commands::animation_import,
            commands::animation_info,
            commands::animation_frame,
            commands::assets_delete,
            commands::assets_rename,
            commands::asset_preview,
            commands::validate_project,
            commands::preview_start,
            commands::preview_still,
            commands::preview_still_cleanup,
            commands::preview_stuck,
            commands::preview_error,
            commands::preview_warning,
            commands::export_targets,
            commands::build_templates,
            commands::font_status,
            commands::export_project,
            commands::export_reveal,
            commands::dialog_pick_folder,
            commands::dialog_pick_import_files,
            commands::dialog_pick_save_folder,
            commands::style_save,
            commands::style_import,
            commands::my_styles_list,
            commands::my_styles_save,
            commands::my_styles_delete,
            commands::bundled_style_presets,
            commands::tutorial_info,
            commands::tutorial_start,
            commands::tutorial_reset,
            commands::tutorial_set_progress,
            commands::example_open,
        ])
        .run(tauri::generate_context!())
        .expect("error while running the VN-Maker editor");
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::linux_env_defaults;

    #[test]
    fn dmabuf_renderer_default_only_when_unset() {
        assert_eq!(
            linux_env_defaults(|_| false),
            vec![("WEBKIT_DISABLE_DMABUF_RENDERER", "1")]
        );

        let user_set = |key: &str| key == "WEBKIT_DISABLE_DMABUF_RENDERER";
        assert!(
            linux_env_defaults(user_set).is_empty(),
            "a user-set value (including 0) must win"
        );

        let other_set = |key: &str| key == "SOMETHING_ELSE";
        assert_eq!(linux_env_defaults(other_set).len(), 1);
    }
}
