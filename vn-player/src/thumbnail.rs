//! Thumbnail encoding with hard byte caps (spec/screens §5.3).
//!
//! Encodes as JPEG; if the quality floor still exceeds the cap, downscales and
//! retries until it fits. Uses the player's existing `image` crate.

use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::RgbaImage;

pub const SMALL_CAP_BYTES: usize = 32 * 1024;
pub const LARGE_CAP_BYTES: usize = 120 * 1024;
const QUALITIES: [u8; 5] = [85, 70, 55, 40, 30];

/// Encode `image` as JPEG no larger than `max_bytes` (re-encoding and
/// downscaling until it fits). Returns `None` only for an empty image or if
/// encoding itself fails.
pub fn fit_thumbnail(image: &RgbaImage, max_bytes: usize) -> Option<Vec<u8>> {
    if image.width() == 0 || image.height() == 0 {
        return None;
    }
    let mut current = image.clone();
    loop {
        let rgb = image::DynamicImage::ImageRgba8(current.clone()).to_rgb8();
        let mut last = Vec::new();
        for quality in QUALITIES {
            let mut out = Vec::new();
            let mut encoder = JpegEncoder::new_with_quality(&mut out, quality);
            encoder
                .encode(
                    rgb.as_raw(),
                    rgb.width(),
                    rgb.height(),
                    image::ColorType::Rgb8,
                )
                .ok()?;
            if out.len() <= max_bytes {
                return Some(out);
            }
            last = out;
        }
        if current.width() <= 1 && current.height() <= 1 {
            return Some(last);
        }
        let nw = ((current.width() as f32 * 0.8).floor() as u32).max(1);
        let nh = ((current.height() as f32 * 0.8).floor() as u32).max(1);
        if nw == current.width() && nh == current.height() {
            return Some(last);
        }
        current = image::imageops::resize(&current, nw, nh, FilterType::Triangle);
    }
}

/// Fit using the theme's thumbnail size cap.
pub fn fit_for_size(image: &RgbaImage, large: bool) -> Option<Vec<u8>> {
    fit_thumbnail(
        image,
        if large {
            LARGE_CAP_BYTES
        } else {
            SMALL_CAP_BYTES
        },
    )
}

/// Resize a captured game frame to the theme's thumbnail width (160 small /
/// 320 large) and encode it under the byte cap, preserving aspect ratio.
pub fn encode_frame_for_size(frame: &RgbaImage, large: bool) -> Option<Vec<u8>> {
    if frame.width() == 0 || frame.height() == 0 {
        return None;
    }
    let width = if large { 320 } else { 160 };
    let height = ((width as u64 * frame.height() as u64 / frame.width() as u64) as u32).max(1);
    let resized = image::imageops::resize(frame, width, height, FilterType::Triangle);
    fit_for_size(&resized, large)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn noisy(width: u32, height: u32) -> RgbaImage {
        let mut img = RgbaImage::new(width, height);
        let mut state = 0x1234_5678u32;
        for (x, y, px) in img.enumerate_pixels_mut() {
            state = state.wrapping_mul(1664525).wrapping_add(1013904223);
            *px = image::Rgba([
                (state >> 24) as u8,
                (state >> 16) as u8,
                (x.wrapping_add(y)) as u8,
                255,
            ]);
        }
        img
    }

    #[test]
    fn caps_are_enforced_by_quality_or_downscale() {
        for (large, cap) in [(false, SMALL_CAP_BYTES), (true, LARGE_CAP_BYTES)] {
            let src = noisy(if large { 320 } else { 160 }, if large { 180 } else { 90 });
            let out = fit_for_size(&src, large).expect("encoded");
            assert_eq!(&out[..2], &[0xFF, 0xD8], "JPEG magic");
            assert!(out.len() <= cap, "{} > {cap}", out.len());
        }
        assert!(fit_thumbnail(&RgbaImage::new(0, 0), 100).is_none());
    }

    #[test]
    fn noisy_full_hd_frame_stays_under_small_and_large_caps() {
        let frame = noisy(1920, 1080);
        for (large, cap) in [(false, SMALL_CAP_BYTES), (true, LARGE_CAP_BYTES)] {
            let out = encode_frame_for_size(&frame, large).expect("encoded");
            assert_eq!(&out[..2], &[0xFF, 0xD8], "JPEG magic");
            assert!(out.len() <= cap, "{} > {cap}", out.len());
            let decoded = image::load_from_memory(&out).expect("decodes").to_rgba8();
            assert_eq!(decoded.width(), if large { 320 } else { 160 });
            assert_eq!(decoded.height(), if large { 180 } else { 90 });
        }
    }
}
