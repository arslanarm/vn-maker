//! Screenshot naming, platform data-dir rules, capture/toast ordering state
//! and full-frame PNG encoding (Y-flipped from macroquad's GL framebuffer).
//! No macroquad dependency outside the runtime PNG helper.

use std::path::PathBuf;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Platform {
    Linux,
    Macos,
    Windows,
}

pub fn current_platform() -> Platform {
    if cfg!(target_os = "windows") {
        Platform::Windows
    } else if cfg!(target_os = "macos") {
        Platform::Macos
    } else {
        Platform::Linux
    }
}

/// Environment inputs for the per-user data directory (same rules as saves).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct DataDirEnv {
    pub xdg_data_home: Option<PathBuf>,
    pub home: Option<PathBuf>,
    pub appdata: Option<PathBuf>,
    pub temp_dir: PathBuf,
}

/// `$XDG_DATA_HOME/vn-maker`, `~/Library/Application Support/vn-maker`,
/// `%APPDATA%\vn-maker` or the temp fallback; mirrors `storage::native_base_dir`.
pub fn data_dir_for(platform: Platform, env: &DataDirEnv) -> PathBuf {
    if platform == Platform::Windows {
        if let Some(appdata) = &env.appdata {
            return appdata.join("vn-maker");
        }
    }
    if platform == Platform::Macos {
        if let Some(home) = &env.home {
            return home
                .join("Library")
                .join("Application Support")
                .join("vn-maker");
        }
    }
    if let Some(xdg) = &env.xdg_data_home {
        if !xdg.as_os_str().is_empty() {
            return xdg.join("vn-maker");
        }
    }
    if let Some(home) = &env.home {
        return home.join(".local").join("share").join("vn-maker");
    }
    env.temp_dir.join("vn-maker")
}

pub fn screenshots_dir_for(platform: Platform, env: &DataDirEnv, game_id: &str) -> PathBuf {
    data_dir_for(platform, env)
        .join(game_id)
        .join("screenshots")
}

/// Convert Unix days since 1970-01-01 to a proleptic Gregorian `(year, month, day)`.
fn civil_from_days(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = mp + if mp < 10 { 3 } else { -9 };
    (y + i64::from(m <= 2), m as u32, d as u32)
}

/// UTC timestamp file name: `screenshot-YYYYMMDD-HHMMSS-mmm.png`.
pub fn screenshot_file_name(timestamp_ms: u64) -> String {
    let secs = (timestamp_ms / 1000) as i64;
    let millis = timestamp_ms % 1000;
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    let (year, month, day) = civil_from_days(days);
    let hour = rem / 3600;
    let minute = (rem % 3600) / 60;
    let second = rem % 60;
    format!(
        "screenshot-{year:04}{month:02}{day:02}-{hour:02}{minute:02}{second:02}-{millis:03}.png"
    )
}

/// State machine for one screenshot request: request (key S) → capture after
/// the frame draw → toast only after the capture finished (so it is not in the
/// image).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct ScreenshotFlow {
    pub pending: bool,
    pub capturing: bool,
    pub toast_queued: bool,
}

impl ScreenshotFlow {
    pub fn request(&mut self) {
        self.pending = true;
    }

    pub fn begin_capture(&mut self) {
        if self.pending {
            self.pending = false;
            self.capturing = true;
            self.toast_queued = false;
        }
    }

    pub fn finish_capture(&mut self) {
        if self.capturing {
            self.capturing = false;
            self.toast_queued = true;
        }
    }

    pub fn take_toast_queued(&mut self) -> bool {
        std::mem::take(&mut self.toast_queued)
    }
}

#[cfg(not(target_arch = "wasm32"))]
pub fn now_millis() -> u64 {
    use std::time::{SystemTime, UNIX_EPOCH};
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis().min(u64::MAX as u128) as u64)
        .unwrap_or(0)
}

#[cfg(target_arch = "wasm32")]
pub fn now_millis() -> u64 {
    extern "C" {
        fn vn_now_ms() -> f64;
    }
    let millis = unsafe { vn_now_ms() };
    if millis.is_finite() && millis > 0.0 {
        millis.min(u64::MAX as f64) as u64
    } else {
        0
    }
}

/// Encode one full-frame RGBA buffer (macroquad `get_screen_data`: GL rows are
/// bottom-up) as a normal top-down PNG. The buffer is flipped in place and
/// dropped when this function returns, so only one full-frame RGBA buffer is
/// alive during encoding.
#[cfg(feature = "runtime")]
pub fn encode_screenshot_png(
    width: u32,
    height: u32,
    mut bottom_up_rgba: Vec<u8>,
) -> Result<Vec<u8>, String> {
    use image::ImageEncoder;
    if width == 0 || height == 0 {
        return Err("screen has zero size".into());
    }
    let expected = width as usize * height as usize * 4;
    if bottom_up_rgba.len() != expected {
        return Err(format!(
            "screen buffer has {} bytes, expected {expected}",
            bottom_up_rgba.len()
        ));
    }
    let row = width as usize * 4;
    let height = height as usize;
    for y in 0..height / 2 {
        let top = y * row;
        let bottom = (height - 1 - y) * row;
        if top == bottom {
            break;
        }
        for index in 0..row {
            bottom_up_rgba.swap(top + index, bottom + index);
        }
    }
    // A screen capture is opaque: blended translucent rectangles can leave the
    // GL framebuffer alpha below 255, which would make the PNG look faded when
    // viewed on a light background. Force alpha to 255 in place.
    for pixel in bottom_up_rgba.as_chunks_mut::<4>().0 {
        pixel[3] = 255;
    }
    let mut png = Vec::new();
    image::codecs::png::PngEncoder::new(&mut png)
        .write_image(
            &bottom_up_rgba,
            width,
            height as u32,
            image::ColorType::Rgba8,
        )
        .map_err(|error| format!("PNG encoding failed: {error}"))?;
    Ok(png)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn env() -> DataDirEnv {
        DataDirEnv {
            xdg_data_home: Some(PathBuf::from("/xdg")),
            home: Some(PathBuf::from("/home/me")),
            appdata: Some(PathBuf::from("C:\\Users\\me\\AppData\\Roaming")),
            temp_dir: PathBuf::from("/tmp"),
        }
    }

    #[test]
    fn screenshot_data_dir_follows_platform_rules() {
        let env = env();
        assert_eq!(
            screenshots_dir_for(Platform::Linux, &env, "krysha_demo"),
            PathBuf::from("/xdg/vn-maker/krysha_demo/screenshots")
        );
        assert_eq!(
            screenshots_dir_for(Platform::Windows, &env, "krysha_demo"),
            PathBuf::from("C:\\Users\\me\\AppData\\Roaming")
                .join("vn-maker")
                .join("krysha_demo")
                .join("screenshots")
        );
        assert_eq!(
            screenshots_dir_for(Platform::Macos, &env, "krysha_demo"),
            PathBuf::from("/home/me")
                .join("Library")
                .join("Application Support")
                .join("vn-maker")
                .join("krysha_demo")
                .join("screenshots")
        );
        // Linux falls back to ~/.local/share when XDG_DATA_HOME is unset/empty,
        // then to the temp directory when HOME is also absent.
        let no_xdg = DataDirEnv {
            xdg_data_home: None,
            ..env.clone()
        };
        assert_eq!(
            screenshots_dir_for(Platform::Linux, &no_xdg, "g"),
            PathBuf::from("/home/me")
                .join(".local")
                .join("share")
                .join("vn-maker")
                .join("g")
                .join("screenshots")
        );
        let bare = DataDirEnv {
            xdg_data_home: None,
            home: None,
            appdata: None,
            temp_dir: PathBuf::from("/tmp"),
        };
        assert_eq!(
            screenshots_dir_for(Platform::Linux, &bare, "g"),
            PathBuf::from("/tmp/vn-maker/g/screenshots")
        );
        // Windows without APPDATA and macOS without HOME keep the old fallback
        // chain (XDG/HOME/temp), matching native_base_dir.
        let win_bare = DataDirEnv {
            xdg_data_home: None,
            home: Some(PathBuf::from("/home/me")),
            appdata: None,
            temp_dir: PathBuf::from("/tmp"),
        };
        assert_eq!(
            screenshots_dir_for(Platform::Windows, &win_bare, "g"),
            PathBuf::from("/home/me")
                .join(".local")
                .join("share")
                .join("vn-maker")
                .join("g")
                .join("screenshots")
        );
    }

    #[test]
    fn screenshot_file_name_is_utc_timestamped_png() {
        assert_eq!(
            screenshot_file_name(0),
            "screenshot-19700101-000000-000.png"
        );
        assert_eq!(
            screenshot_file_name(1_700_000_000_123),
            "screenshot-20231114-221320-123.png"
        );
        assert_eq!(
            screenshot_file_name(1_700_000_000_999),
            "screenshot-20231114-221320-999.png"
        );
        assert!(screenshot_file_name(42).ends_with(".png"));
    }

    #[test]
    fn toast_is_queued_only_after_capture_finishes() {
        let mut flow = ScreenshotFlow::default();
        assert!(!flow.capturing && !flow.toast_queued);
        flow.request();
        assert!(flow.pending);
        flow.begin_capture();
        assert!(flow.capturing, "draw/capture frame is active");
        assert!(
            !flow.toast_queued,
            "the screenshot toast is not queued while the frame is captured"
        );
        assert!(!flow.take_toast_queued());
        flow.finish_capture();
        assert!(!flow.capturing);
        assert!(flow.toast_queued, "toast appears after the capture");
        assert!(flow.take_toast_queued());
        assert!(!flow.toast_queued);
        // A second request starts a fresh capture/toast cycle.
        flow.request();
        flow.begin_capture();
        flow.finish_capture();
        assert!(flow.take_toast_queued());
    }

    #[cfg(feature = "runtime")]
    #[test]
    fn png_encode_y_flips_and_decodes_back() {
        // get_screen_data rows are bottom-up: row 0 = bottom (red), row 1 = top
        // (blue). The saved PNG must show blue on top and red at the bottom.
        let red = [255u8, 0, 0, 128];
        let blue = [0u8, 0, 255, 64];
        let bottom_up = [&red[..], &red[..], &blue[..], &blue[..]].concat();
        let png = encode_screenshot_png(2, 2, bottom_up).expect("encode");
        assert_eq!(&png[..8], b"\x89PNG\r\n\x1a\n");
        let decoded = image::load_from_memory(&png).expect("decode").to_rgba8();
        assert_eq!(decoded.dimensions(), (2, 2));
        assert_eq!(
            decoded.get_pixel(0, 0).0,
            [0, 0, 255, 255],
            "top row is opaque blue"
        );
        assert_eq!(decoded.get_pixel(1, 0).0, [0, 0, 255, 255]);
        assert_eq!(
            decoded.get_pixel(0, 1).0,
            [255, 0, 0, 255],
            "bottom row is opaque red"
        );
        assert_eq!(decoded.get_pixel(1, 1).0, [255, 0, 0, 255]);
        // Bad buffers fail cleanly without panicking.
        assert!(encode_screenshot_png(0, 2, Vec::new()).is_err());
        assert!(encode_screenshot_png(2, 2, vec![0; 3]).is_err());
    }
}
