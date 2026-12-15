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
- `src/lib.rs`: `#![allow(warnings)]` (warnings are denied in CI for path
  dependencies) and `cfg(one_screenshot)` disabled (`cfg(any())`) so no
  check-cfg warning is emitted.

The runtime patch changes only the timing of atlas texture deletion.

## Updating

1. Fetch the new macroquad crate from crates.io into `vendor/macroquad`.
2. Re-apply the changes above (diff against the registry copy) and update the
   version here and in `Cargo.lock`.
3. Re-run the QA web repro (drawer/ADV and demo Say hello paths) and
   `scripts/check.sh` + `scripts/e2e-export.sh`.

## Bundled upstream files

`src/ProggyClean.ttf`, `src/font.png` and `src/ui/combobox.img` are unchanged
upstream macroquad files embedded via `include_bytes!` (default font, UI atlas
and combobox image). They are kept because the crate does not compile without
them. `ProggyClean.ttf` is the ProggyClean bitmap font by Tristan Grimmer,
distributed under the MIT licence (see the upstream macroquad repository for
the full notice); the other two images are part of upstream macroquad.
