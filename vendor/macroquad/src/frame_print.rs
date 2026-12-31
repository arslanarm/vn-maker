//! A fingerprint of the picture: a number that changes when anything drawn in
//! a frame differs from the frame before (local patch, task #tf3x9mm5).
//!
//! Off until [`enable`] is called, and then it only reads the draw calls: what
//! is drawn is the same either way. The `_Time` uniform is left out, a shader
//! that moves on it alone is not noticed.

use std::cell::Cell;
use std::hash::Hasher;

#[derive(Clone, Copy)]
struct Print {
    /// The frame being drawn.
    current: u64,
    /// The last frame drawn to its end.
    last: u64,
}

thread_local! {
    static PRINT: Cell<Option<Print>> = const { Cell::new(None) };
}

/// FxHash: quick, and good enough to tell two frames apart.
#[derive(Default)]
pub(crate) struct Fx(u64);

impl Fx {
    pub(crate) fn word(&mut self, word: u64) {
        self.0 = (self.0.rotate_left(5) ^ word).wrapping_mul(0x517c_c1b7_2722_0a95);
    }

    pub(crate) fn pair(&mut self, a: f32, b: f32) {
        self.word((a.to_bits() as u64) << 32 | b.to_bits() as u64);
    }
}

impl Hasher for Fx {
    fn write(&mut self, bytes: &[u8]) {
        for part in bytes.chunks(8) {
            let mut word = [0u8; 8];
            word[..part.len()].copy_from_slice(part);
            self.word(u64::from_le_bytes(word));
        }
    }

    fn finish(&self) -> u64 {
        self.0
    }
}

/// Start taking the fingerprint of every frame.
pub fn enable() {
    PRINT.with(|cell| {
        if cell.get().is_none() {
            cell.set(Some(Print {
                current: 0,
                last: 0,
            }));
        }
    });
}

/// The fingerprint of the last whole frame, `None` while it is not taken.
pub fn last() -> Option<u64> {
    PRINT.with(|cell| cell.get().map(|print| print.last))
}

/// Add a part of the frame being drawn. `part` runs only when enabled.
pub(crate) fn add(part: impl FnOnce(&mut Fx)) {
    PRINT.with(|cell| {
        if let Some(print) = cell.get() {
            let mut hash = Fx(print.current);
            part(&mut hash);
            cell.set(Some(Print {
                current: hash.finish(),
                ..print
            }));
        }
    });
}

pub(crate) fn end_frame() {
    PRINT.with(|cell| {
        if let Some(print) = cell.get() {
            cell.set(Some(Print {
                current: 0,
                last: print.current,
            }));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn frame(words: &[u64]) -> Option<u64> {
        for word in words {
            add(|hash| hash.word(*word));
        }
        end_frame();
        last()
    }

    #[test]
    fn the_same_frame_has_the_same_print_and_any_change_another() {
        assert_eq!(frame(&[1, 2]), None);
        enable();
        let first = frame(&[1, 2]);
        assert!(first.is_some());
        assert_eq!(frame(&[1, 2]), first);
        assert_ne!(frame(&[1, 3]), first);
        assert_ne!(frame(&[2, 1]), first);
        assert_ne!(frame(&[1]), first);
        assert_eq!(frame(&[1, 2]), first);
    }
}
