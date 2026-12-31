# Local macroquad patch

Upstream: `macroquad 0.4.16` (crates.io).

## Changes

- `src/text/atlas.rs`: when a font glyph atlas grows, the old texture id is
  queued in `PENDING_TEXTURE_DELETE` instead of being deleted immediately;
  `flush_pending_texture_deletes()` deletes queued ids at a safe point.
  Why: macroquad deleted the old atlas texture while it could still be
  referenced by the current frame's GL batch, which produced
  `glBindTexture called with an already deleted texture ID` on web
  (task #4ikmya2p).
- `src/text.rs`: re-export `flush_pending_texture_deletes`; the player calls it
  at the start of each frame in `run_loaded`.
- `src/text.rs`: new public `Font::line_metrics` (font-wide ascent/descent for
  the editor's text overlay); nothing upstream calls it.
- `src/text.rs`: new `Font::set_fallbacks` and the private `glyph_font` it
  feeds: a letter the font lacks is rasterised from the first fallback that has
  it. The only changed upstream line is the `rasterize` call in `cache_glyph`,
  which both `measure_text` and `draw_text_ex` go through, so a letter is
  measured and drawn from the same font. Ascent, descent and line metrics are
  always the main font's. Without fallbacks, and for letters the main font has,
  nothing changes (task #zf5y8y9e).
- `src/lib.rs`: `#![allow(warnings)]` (warnings are denied in CI for path
  dependencies) and `cfg(one_screenshot)` disabled (`cfg(any())`) so no
  check-cfg warning is emitted.
- `src/quad_gl.rs`: the default triangle/line pipeline now sets
  `alpha_blend` to `ONE, ONE_MINUS_SRC_ALPHA` (colour blending stays
  `SRC_ALPHA, ONE_MINUS_SRC_ALPHA`). Before, the alpha channel was blended
  with `SRC_ALPHA` too, so drawing onto a transparent render target squared
  the alpha (`a²`) and dropped brightness; text outlines/shadows rendered into
  the caption cache, faux-italic render targets and backdrop-blur captures came
  out with wrong alpha. RGB when drawing to the screen is unchanged.
- `src/frame_print.rs` (new), called from `QuadGl::draw`, `QuadGl::clear` and
  `Context::end_frame`: a fingerprint of the drawn frame, so the editor's
  preview can stop drawing a picture that stands still. Off until `enable()`,
  which only the preview calls; it reads the draw calls and changes none.
- `src/time.rs`: `skip_stop`, so what runs on `get_time` or `get_frame_time`
  doesn't jump after such a stop (task #tf3x9mm5).

## Updating

1. Fetch the new macroquad crate from crates.io into `vendor/macroquad`.
2. Re-apply the changes above (diff against the registry copy), including the
   `alpha_blend` fix in `src/quad_gl.rs`, and update the version here and in
   `Cargo.lock`.
3. Re-run the QA web repro (drawer/ADV and demo Say hello paths) and
   `scripts/check.sh` + `scripts/e2e-export.sh`.

## Bundled upstream files

`src/ProggyClean.ttf`, `src/font.png` and `src/ui/combobox.img` are unchanged
upstream macroquad files embedded via `include_bytes!` (default font, UI atlas
and combobox image). They are kept because the crate does not compile without
them. `ProggyClean.ttf` is the ProggyClean bitmap font by Tristan Grimmer,
distributed under the MIT licence (see the upstream macroquad repository for
the full notice); the other two images are part of upstream macroquad.
