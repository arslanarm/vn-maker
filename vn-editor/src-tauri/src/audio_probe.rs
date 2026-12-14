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
pub fn plugin_dirs(system_path: Option<&OsStr>, extra_path: Option<&OsStr>) -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Some(value) = system_path {
        dirs.extend(
            value
                .to_string_lossy()
                .split(':')
                .filter(|part| !part.is_empty())
                .map(PathBuf::from),
        );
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
        dirs.extend(
            value
                .to_string_lossy()
                .split(':')
                .filter(|part| !part.is_empty())
                .map(PathBuf::from),
        );
    }
    dirs
}

pub fn audio_support() -> AudioSupport {
    #[cfg(target_os = "linux")]
    {
        let system = std::env::var_os("GST_PLUGIN_SYSTEM_PATH_1_0")
            .or_else(|| std::env::var_os("GST_PLUGIN_SYSTEM_PATH"));
        let extra =
            std::env::var_os("GST_PLUGIN_PATH_1_0").or_else(|| std::env::var_os("GST_PLUGIN_PATH"));
        let dirs = plugin_dirs(system.as_deref(), extra.as_deref());
        support_from_dirs(&dirs)
    }
    #[cfg(not(target_os = "linux"))]
    {
        AudioSupport {
            available: true,
            reason: None,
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
    fn parses_system_and_extra_plugin_paths() {
        let dirs = plugin_dirs(Some(OsStr::new("/a:/b")), Some(OsStr::new("/c")));
        assert_eq!(
            dirs,
            vec![
                PathBuf::from("/a"),
                PathBuf::from("/b"),
                PathBuf::from("/c")
            ]
        );
        let defaults = plugin_dirs(None, None);
        assert!(defaults.iter().any(|dir| dir.ends_with("gstreamer-1.0")));
    }
}
