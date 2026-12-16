//! Pure opaque-pixel bounding boxes for sprites (static images and animation
//! frames). Used by the texture cache so `visual_query` can report the visible
//! part of a sprite without scanning pixels per query.

use vn_core::animation::manifest::AnimationFrame;

use crate::layout::OpaqueBounds;

/// Opaque bounds (`alpha > 0`) inside one sub-rectangle of an RGBA8 image,
/// normalized to that sub-rectangle. Returns `None` when every pixel is
/// transparent or the rectangle is empty/out of bounds.
pub fn frame_opaque_bounds(
    rgba: &[u8],
    image_width: u32,
    image_height: u32,
    x: u32,
    y: u32,
    w: u32,
    h: u32,
) -> Option<OpaqueBounds> {
    if w == 0 || h == 0 || image_width == 0 || image_height == 0 {
        return None;
    }
    let x1 = x.saturating_add(w).min(image_width);
    let y1 = y.saturating_add(h).min(image_height);
    if x >= x1 || y >= y1 {
        return None;
    }
    if rgba.len() < (image_width as usize) * (image_height as usize) * 4 {
        return None;
    }
    let mut min_x = u32::MAX;
    let mut min_y = u32::MAX;
    let mut max_x = 0u32;
    let mut max_y = 0u32;
    for py in y..y1 {
        for px in x..x1 {
            let index = ((py as usize) * (image_width as usize) + px as usize) * 4;
            if rgba[index + 3] > 0 {
                min_x = min_x.min(px);
                min_y = min_y.min(py);
                max_x = max_x.max(px);
                max_y = max_y.max(py);
            }
        }
    }
    if min_x == u32::MAX {
        return None;
    }
    Some(OpaqueBounds {
        x: (min_x - x) as f32 / w as f32,
        y: (min_y - y) as f32 / h as f32,
        w: (max_x - min_x + 1) as f32 / w as f32,
        h: (max_y - min_y + 1) as f32 / h as f32,
    })
}

/// Opaque bounds of a whole RGBA8 image.
pub fn image_opaque_bounds(rgba: &[u8], width: u32, height: u32) -> Option<OpaqueBounds> {
    frame_opaque_bounds(rgba, width, height, 0, 0, width, height)
}

/// Union over every animation frame (each frame is normalized to its own
/// logical frame rectangle, because every frame is drawn into the same dest).
pub fn animation_opaque_bounds(
    rgba: &[u8],
    atlas_width: u32,
    atlas_height: u32,
    frames: &[AnimationFrame],
) -> Option<OpaqueBounds> {
    let mut union: Option<OpaqueBounds> = None;
    for frame in frames {
        let Some(bounds) = frame_opaque_bounds(
            rgba,
            atlas_width,
            atlas_height,
            frame.x,
            frame.y,
            frame.w,
            frame.h,
        ) else {
            continue;
        };
        union = Some(match union {
            None => bounds,
            Some(current) => {
                let x0 = current.x.min(bounds.x);
                let y0 = current.y.min(bounds.y);
                let x1 = (current.x + current.w).max(bounds.x + bounds.w);
                let y1 = (current.y + current.h).max(bounds.y + bounds.h);
                OpaqueBounds {
                    x: x0,
                    y: y0,
                    w: x1 - x0,
                    h: y1 - y0,
                }
            }
        });
    }
    union
}

#[cfg(test)]
mod tests {
    use super::*;

    fn image(width: u32, height: u32, opaque: &[(u32, u32)]) -> Vec<u8> {
        let mut bytes = vec![0u8; (width * height * 4) as usize];
        for &(x, y) in opaque {
            let index = ((y * width + x) * 4) as usize;
            bytes[index] = 255;
            bytes[index + 1] = 255;
            bytes[index + 2] = 255;
            bytes[index + 3] = 255;
        }
        bytes
    }

    #[test]
    fn opaque_bounds_ignore_transparent_pixels_and_are_normalized() {
        let rgba = image(10, 20, &[(2, 4), (5, 9), (4, 6)]);
        let bounds = image_opaque_bounds(&rgba, 10, 20).unwrap();
        assert_eq!(bounds.x, 0.2);
        assert_eq!(bounds.y, 0.2);
        assert_eq!(bounds.w, 0.4);
        assert_eq!(bounds.h, 0.3);
        assert_eq!(image_opaque_bounds(&image(10, 20, &[]), 10, 20), None);
    }

    #[test]
    fn animation_bounds_union_all_frames_in_frame_coordinates() {
        // Atlas 20x10: frame A at (0,0,10,10) has opaque pixels at (2,2) and
        // (4,4); frame B at (10,0,10,10) has an opaque pixel at (8,7) local.
        let mut rgba = image(20, 10, &[(2, 2), (4, 4), (18, 7)]);
        rgba[((7 * 20 + 18) * 4 + 3) as usize] = 200;
        let frames = vec![
            AnimationFrame {
                x: 0,
                y: 0,
                w: 10,
                h: 10,
                delay_ms: 100,
            },
            AnimationFrame {
                x: 10,
                y: 0,
                w: 10,
                h: 10,
                delay_ms: 100,
            },
        ];
        let bounds = animation_opaque_bounds(&rgba, 20, 10, &frames).unwrap();
        assert!((bounds.x - 0.2).abs() < 1e-6);
        assert!((bounds.y - 0.2).abs() < 1e-6);
        assert!((bounds.w - 0.7).abs() < 1e-6);
        assert!((bounds.h - 0.6).abs() < 1e-6);
    }
}
