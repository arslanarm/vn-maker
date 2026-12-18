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
