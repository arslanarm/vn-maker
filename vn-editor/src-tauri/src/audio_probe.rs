//! Cheap Linux probe for WebKitGTK audio-preview support.
//!
//! WebKitGTK builds its GStreamer pipeline only once a media element is created;
//! without `autoaudiosink` (or without a real sink such as PulseAudio/PipeWire/
//! ALSA) it enters a NULL-GObject path and can crash the web process. The editor
//! asks this probe before it ever creates an `Audio` object.

use std::ffi::OsStr;
use std::path::PathBuf;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AudioSupport {
    pub available: bool,
    pub reason: Option<String>,
}

const AUTODETECT_PLUGIN: &str = "libgstautodetect.so";
const SINK_PLUGINS: [&str; 6] = [
    "libgstpulseaudio.so",
    "libgstpipewire.so",
    "libgstalsa.so",
    "libgstjack.so",
    "libgstoss4audio.so",
    "libgstossaudio.so",
];

const LINUX_REASON: &str = "Audio preview is unavailable: WebKitGTK needs the \
GStreamer autoaudiosink and an audio output plugin. Install gst-plugins-base and \
gst-plugins-good (Arch: gst-plugins-base gst-plugins-good, plus gst-plugin-pipewire \
on PipeWire; Debian/Ubuntu: gstreamer1.0-plugins-base gstreamer1.0-plugins-good).";

const APPIMAGE_REASON: &str = "Audio preview is unavailable: this AppImage does \
not contain usable GStreamer audio plugins. Reinstall the editor AppImage or use \
the .deb with the system GStreamer plugins.";

/// Pure decision over plugin directories, so tests can use a temporary folder.
pub fn support_from_dirs(dirs: &[PathBuf]) -> AudioSupport {
    let present = |name: &str| dirs.iter().any(|dir| dir.join(name).is_file());
    if present(AUTODETECT_PLUGIN) && SINK_PLUGINS.iter().any(|name| present(name)) {
        AudioSupport {
            available: true,
            reason: None,
        }
    } else {
        AudioSupport {
            available: false,
            reason: Some(LINUX_REASON.to_string()),
        }
    }
}

/// GStreamer's search path: `*_SYSTEM_PATH_1_0` replaces the built-in dirs,
/// `*_PATH_1_0` adds to them. `None` means the variable is unset.
pub fn plugin_dirs(
    system_path: Option<&OsStr>,
    extra_path: Option<&OsStr>,
    app_dir: Option<&std::path::Path>,
) -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Some(app_dir) = app_dir {
        // Inside an AppImage never trust the host plugin dirs: the bundled
        // GStreamer must use the plugins shipped with the AppImage. If AppRun
        // did not set GST_PLUGIN_SYSTEM_PATH, find the bundled dirs ourselves.
        if let Some(value) = system_path {
            dirs.extend(split_paths(value));
        } else {
            dirs.extend(bundled_plugin_dirs(&app_dir.join("usr/lib")));
        }
    } else if let Some(value) = system_path {
        dirs.extend(split_paths(value));
    } else {
        for path in [
            "/usr/lib/gstreamer-1.0",
            "/usr/lib64/gstreamer-1.0",
            "/usr/lib/x86_64-linux-gnu/gstreamer-1.0",
            "/usr/lib/aarch64-linux-gnu/gstreamer-1.0",
            "/usr/local/lib/gstreamer-1.0",
        ] {
            dirs.push(PathBuf::from(path));
        }
    }
    if let Some(value) = extra_path {
        dirs.extend(split_paths(value));
    }
    dirs
}

fn split_paths(value: &OsStr) -> Vec<PathBuf> {
    value
        .to_string_lossy()
        .split(':')
        .filter(|part| !part.is_empty())
        .map(PathBuf::from)
        .collect()
}

/// Find `gstreamer-1.0` plugin dirs under an AppImage's `usr/lib` tree.
fn bundled_plugin_dirs(usr_lib: &std::path::Path) -> Vec<PathBuf> {
    let mut found = Vec::new();
    let mut stack = vec![(usr_lib.to_path_buf(), 0usize)];
    while let Some((dir, depth)) = stack.pop() {
        if depth > 4 {
            continue;
        }
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_dir() {
                continue;
            }
            if path.file_name().and_then(OsStr::to_str) == Some("gstreamer-1.0") {
                found.push(path);
            } else if depth < 4 {
                stack.push((path, depth + 1));
            }
        }
    }
    found.sort();
    found
}

pub fn audio_support() -> AudioSupport {
    #[cfg(target_os = "linux")]
    {
        let system = std::env::var_os("GST_PLUGIN_SYSTEM_PATH_1_0")
            .or_else(|| std::env::var_os("GST_PLUGIN_SYSTEM_PATH"));
        let extra =
            std::env::var_os("GST_PLUGIN_PATH_1_0").or_else(|| std::env::var_os("GST_PLUGIN_PATH"));
        let app_dir = std::env::var_os("APPDIR").map(PathBuf::from);
        if std::env::var_os("APPIMAGE").is_some() && app_dir.is_none() {
            return AudioSupport {
                available: false,
                reason: Some(APPIMAGE_REASON.to_string()),
            };
        }
        let dirs = plugin_dirs(system.as_deref(), extra.as_deref(), app_dir.as_deref());
        let mut support = support_from_dirs(&dirs);
        if !support.available && app_dir.is_some() {
            support.reason = Some(APPIMAGE_REASON.to_string());
        }
        support
    }
    #[cfg(not(target_os = "linux"))]
    {
        AudioSupport {
            available: true,
            reason: None,
        }
    }
}

/// GStreamer registry path for AppImages. Writing the registry into the
/// mounted AppImage is impossible, and the default XDG cache can be read-only;
/// keep it in the user's cache unless the caller already set GST_REGISTRY_1_0.
pub fn appimage_registry_path(
    appimage: bool,
    existing: Option<&OsStr>,
    xdg_cache: Option<&OsStr>,
    home: Option<&OsStr>,
) -> Option<PathBuf> {
    if !appimage || existing.is_some() {
        return None;
    }
    let cache = xdg_cache
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .or_else(|| home.map(|home| PathBuf::from(home).join(".cache")))?;
    Some(cache.join("vn-maker").join("gst-registry.bin"))
}

/// Apply the registry override before WebKit/GStreamer starts (Linux only).
pub fn apply_appimage_registry() {
    #[cfg(target_os = "linux")]
    {
        let path = appimage_registry_path(
            std::env::var_os("APPIMAGE").is_some(),
            std::env::var_os("GST_REGISTRY_1_0").as_deref(),
            std::env::var_os("XDG_CACHE_HOME").as_deref(),
            std::env::var_os("HOME").as_deref(),
        );
        if let Some(path) = path {
            if let Some(parent) = path.parent() {
                if std::fs::create_dir_all(parent).is_ok() {
                    std::env::set_var("GST_REGISTRY_1_0", path);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "vn-audio-probe-{tag}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn needs_autodetect_and_a_real_sink() {
        let dir = temp_dir("both");
        fs::write(dir.join(AUTODETECT_PLUGIN), b"plugin").unwrap();
        fs::write(dir.join("libgstalsa.so"), b"plugin").unwrap();
        assert_eq!(
            support_from_dirs(std::slice::from_ref(&dir)),
            AudioSupport {
                available: true,
                reason: None
            }
        );

        fs::remove_file(dir.join("libgstalsa.so")).unwrap();
        let support = support_from_dirs(std::slice::from_ref(&dir));
        assert!(!support.available);
        assert!(support.reason.unwrap().contains("gst-plugins-base"));
        fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn autodetect_alone_is_not_enough() {
        let dir = temp_dir("autodetect");
        fs::write(dir.join(AUTODETECT_PLUGIN), b"plugin").unwrap();
        assert!(!support_from_dirs(std::slice::from_ref(&dir)).available);
        fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn appimage_uses_only_bundled_plugin_dirs() {
        let app = temp_dir("appimage");
        let bundled = app.join("usr/lib/x86_64-linux-gnu/gstreamer-1.0");
        fs::create_dir_all(&bundled).unwrap();
        fs::write(bundled.join(AUTODETECT_PLUGIN), b"plugin").unwrap();
        fs::write(bundled.join("libgstpulseaudio.so"), b"plugin").unwrap();
        let dirs = plugin_dirs(None, None, Some(&app));
        assert!(dirs.iter().any(|dir| dir.ends_with("gstreamer-1.0")));
        assert!(support_from_dirs(&dirs).available);

        // A partial AppImage fails closed and does not fall back to host dirs.
        fs::remove_file(bundled.join("libgstpulseaudio.so")).unwrap();
        let dirs = plugin_dirs(None, None, Some(&app));
        assert!(!dirs
            .iter()
            .any(|dir| dir == std::path::Path::new("/usr/lib/gstreamer-1.0")));
        assert!(!support_from_dirs(&dirs).available);
        fs::remove_dir_all(app).ok();
    }

    #[test]
    fn appimage_registry_goes_to_user_cache_unless_set() {
        let path = appimage_registry_path(
            true,
            None,
            Some(OsStr::new("/tmp/xdg")),
            Some(OsStr::new("/home/artist")),
        )
        .unwrap();
        assert_eq!(path, PathBuf::from("/tmp/xdg/vn-maker/gst-registry.bin"));

        let fallback =
            appimage_registry_path(true, None, None, Some(OsStr::new("/home/artist"))).unwrap();
        assert_eq!(
            fallback,
            PathBuf::from("/home/artist/.cache/vn-maker/gst-registry.bin")
        );
        assert!(appimage_registry_path(true, Some(OsStr::new("/custom")), None, None).is_none());
        assert!(appimage_registry_path(false, None, None, Some(OsStr::new("/home/x"))).is_none());
    }

    #[test]
    fn parses_system_and_extra_plugin_paths() {
        let dirs = plugin_dirs(Some(OsStr::new("/a:/b")), Some(OsStr::new("/c")), None);
        assert_eq!(
            dirs,
            vec![
                PathBuf::from("/a"),
                PathBuf::from("/b"),
                PathBuf::from("/c")
            ]
        );
        let defaults = plugin_dirs(None, None, None);
        assert!(defaults.iter().any(|dir| dir.ends_with("gstreamer-1.0")));
    }
}
