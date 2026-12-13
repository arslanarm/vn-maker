//! Pure 9-slice geometry, kept free of macroquad so it is unit-testable.

use vn_core::theme::Slice;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rect {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Part {
    /// Source rectangle in texture pixels.
    pub source: Rect,
    /// Destination rectangle in screen pixels.
    pub dest: Rect,
}

impl Rect {
    pub fn new(x: f32, y: f32, w: f32, h: f32) -> Self {
        Rect { x, y, w, h }
    }
}

/// Layout a texture into up to nine destination/source rectangles.
///
/// `slice` margins are texture pixels; `scale` converts them to screen pixels
/// (the UI scale in `fit`/`stretch` modes) so corners keep their proportions.
/// Returns `None` when the slice is unusable for this rect (no margins, margins
/// larger than the texture or the destination), and the caller stretches the
/// whole texture instead.
pub fn layout(
    rect: Rect,
    slice: &Slice,
    scale: f32,
    texture_w: f32,
    texture_h: f32,
) -> Option<Vec<Part>> {
    let asset_scale = slice.scale.max(1) as f32;
    let source_left = slice.left as f32 * asset_scale;
    let source_right = slice.right as f32 * asset_scale;
    let source_top = slice.top as f32 * asset_scale;
    let source_bottom = slice.bottom as f32 * asset_scale;
    let left = slice.left as f32 * scale;
    let right = slice.right as f32 * scale;
    let top = slice.top as f32 * scale;
    let bottom = slice.bottom as f32 * scale;
    if source_left + source_right <= 0.0 && source_top + source_bottom <= 0.0
        || source_left + source_right >= texture_w
        || source_top + source_bottom >= texture_h
        || rect.w < left + right
        || rect.h < top + bottom
    {
        return None;
    }

    let xs = [0.0, source_left, texture_w - source_right, texture_w];
    let ys = [0.0, source_top, texture_h - source_bottom, texture_h];
    let dxs = [
        rect.x,
        rect.x + left,
        rect.x + rect.w - right,
        rect.x + rect.w,
    ];
    let dys = [
        rect.y,
        rect.y + top,
        rect.y + rect.h - bottom,
        rect.y + rect.h,
    ];

    let mut parts = Vec::with_capacity(9);
    for row in 0..3 {
        for column in 0..3 {
            let source = Rect::new(
                xs[column],
                ys[row],
                xs[column + 1] - xs[column],
                ys[row + 1] - ys[row],
            );
            let dest = Rect::new(
                dxs[column],
                dys[row],
                dxs[column + 1] - dxs[column],
                dys[row + 1] - dys[row],
            );
            if source.w <= 0.0 || source.h <= 0.0 || dest.w <= 0.0 || dest.h <= 0.0 {
                continue;
            }
            parts.push(Part { source, dest });
        }
    }
    Some(parts)
}

/// The area used to fill the colour under an image: inset horizontally by the
/// slice margins so rounded corners stay transparent, but full height so the
/// slice bands and the quick bar sit on a solid colour.
pub fn content_rect(rect: Rect, slice: &Slice, scale: f32) -> Rect {
    let left = slice.left as f32 * scale;
    let right = slice.right as f32 * scale;
    Rect::new(
        rect.x + left,
        rect.y,
        (rect.w - left - right).max(0.0),
        rect.h,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn slice(left: u32, right: u32, top: u32, bottom: u32) -> Slice {
        Slice {
            left,
            right,
            top,
            bottom,
            scale: 1,
        }
    }

    #[test]
    fn scales_corner_margins_but_keeps_them_square_on_screen() {
        let parts = layout(
            Rect::new(100.0, 50.0, 800.0, 400.0),
            &slice(64, 64, 64, 64),
            2.0,
            384.0,
            224.0,
        )
        .expect("valid slice");
        assert_eq!(parts.len(), 9);
        let top_left = parts[0];
        assert_eq!(top_left.source, Rect::new(0.0, 0.0, 64.0, 64.0));
        assert_eq!(top_left.dest, Rect::new(100.0, 50.0, 128.0, 128.0));
        let bottom_right = parts[8];
        assert_eq!(bottom_right.source, Rect::new(320.0, 160.0, 64.0, 64.0));
        assert_eq!(bottom_right.dest, Rect::new(772.0, 322.0, 128.0, 128.0));
    }

    #[test]
    fn skips_zero_size_centre_when_the_rect_is_exactly_both_margins() {
        let parts = layout(
            Rect::new(0.0, 0.0, 128.0, 128.0),
            &slice(64, 64, 64, 64),
            1.0,
            384.0,
            224.0,
        )
        .expect("valid slice");
        // Centre row/column have zero size, so only the four corners remain.
        assert_eq!(parts.len(), 4);
    }

    #[test]
    fn content_rect_stays_inside_the_slice_margins() {
        let rect = content_rect(
            Rect::new(10.0, 20.0, 200.0, 100.0),
            &slice(16, 16, 8, 8),
            2.0,
        );
        assert_eq!(rect, Rect::new(42.0, 20.0, 136.0, 100.0));
        // Tiny rects clamp instead of going negative.
        let tiny = content_rect(Rect::new(0.0, 0.0, 10.0, 10.0), &slice(16, 16, 8, 8), 1.0);
        assert_eq!(tiny.w, 0.0);
        assert_eq!(tiny.h, 10.0);
    }

    #[test]
    fn high_resolution_assets_use_base_margins_on_screen() {
        let hi_res = Slice {
            left: 16,
            right: 16,
            top: 16,
            bottom: 16,
            scale: 4,
        };
        let parts = layout(
            Rect::new(0.0, 0.0, 1520.0, 112.0),
            &hi_res,
            2.0,
            384.0,
            224.0,
        )
        .expect("valid slice");
        let top_left = parts[0];
        assert_eq!(top_left.source, Rect::new(0.0, 0.0, 64.0, 64.0));
        assert_eq!(top_left.dest, Rect::new(0.0, 0.0, 32.0, 32.0));
    }

    #[test]
    fn rejects_unusable_slices_and_tiny_rects() {
        assert!(layout(
            Rect::new(0.0, 0.0, 800.0, 200.0),
            &Slice::default(),
            1.0,
            96.0,
            56.0
        )
        .is_none());
        assert!(layout(
            Rect::new(0.0, 0.0, 800.0, 200.0),
            &slice(100, 100, 10, 10),
            1.0,
            96.0,
            56.0
        )
        .is_none());
        assert!(layout(
            Rect::new(0.0, 0.0, 20.0, 200.0),
            &slice(16, 16, 4, 4),
            1.0,
            96.0,
            56.0
        )
        .is_none());
    }
}
