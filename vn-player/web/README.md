# `vn-player/web` — web loader for the player

Files:

| File | Purpose |
| ---- | ------- |
| `index.html` | canvas + script tags, calls `load("vn-player.wasm")` |
| `mq_js_bundle.js` | miniquad/macroquad JS glue (WebGL, audio, sapp_jsutils, quad-net) |
| `vn_localstorage.js` | ~30-line raw-pointer localStorage bridge (`vn_local_get` / `vn_local_set`) |
| `vn_preview.js` | editor preview bridge: reads `?scene=`/`?step=` and posts stuck/end messages |

The player fetches `game.vnb` (a packed bundle, see `spec/bundle-format`) from
the same directory once it starts, so the served folder needs `index.html`,
`vn-player.wasm` and `game.vnb` together.

## Vendored JavaScript

`mq_js_bundle.js` is vendored from **macroquad 0.4.16**
(<https://github.com/not-fl3/macroquad>), MIT/Apache-2.0. Two local patches were
applied (also recorded in the file header; keep them when upgrading macroquad):

1. quad-net plugin:
   ```diff
   - register_plugin = function (importObject) { … }
   + window.register_plugin = function (importObject) { … }
   ```
   Without it the strict-mode script throws `ReferenceError: register_plugin is
   not defined`.
2. No blocking JavaScript alert dialogs: every upstream `alert` is now
   `console.warn`/`console.error`. Most importantly, a missing
   `WEBGL_depth_texture` extension only warns — the player does not need depth
   textures, but WebKitGTK (the Tauri preview) does not expose it, and the modal
   used to freeze the first preview. `scripts/check-web-alerts.sh` (run by
   `scripts/check.sh`) fails if any `alert(` returns to `vn-player/web/*.js`.

`vn_localstorage.js` exists because `quad-storage`'s JS glue does not match
macroquad 0.4.16's bundle (see `reports/macroquad-spike`). Web saves go to
localStorage; native saves go to a per-user directory (wave-3 menus task).

## Build and run

The player loads assets from the bundle at runtime, so build the wasm and copy
it next to the loader together with a packed `game.vnb`:

```sh
cargo build -p vn-player --features runtime --target wasm32-unknown-unknown --release
cp target/wasm32-unknown-unknown/release/vn-player.wasm vn-player/web/
cp path/to/game.vnb vn-player/web/          # gitignored, do not commit bundles
(cd vn-player/web && python3 -m http.server "$SWARM_PORT_BASE")
# open http://127.0.0.1:$SWARM_PORT_BASE/ — click once to unlock audio
```

Stop the server when done. `vn-player/web/*.wasm` and `*.vnb` are gitignored.

## Known browser warning on page reload

On some Chromium/GPU setups reloading a page that runs the player logs:

```
WebGL: INVALID_OPERATION: glBindTexture: texture ... already deleted texture ID N!
```

This comes from the browser's WebGL command decoder while it tears down the old
GPU context, not from the player logic:

- the player never deletes textures itself — decoded images live in a per-run
  cache for the whole session, and macroquad only defers deletion to its
  per-frame garbage collector;
- a wasm module instance has no Rust destructors that run at page unload, so the
  player issues no `glDeleteTextures` during a reload;
- the browser destroys the WebGL context on unload and reports the stale handle
  while cleaning up.

It does not occur during normal play, does not affect saves, and cannot be
suppressed from Rust. Software rendering (headless Chromium/SwiftShader) may also
log `GPU stall due to ReadPixels` performance warnings; those are Chromium
compositor messages, unrelated to the player. Neither affects behaviour.

## Editor preview bridge (`vn_preview.js`)

The wasm player imports these functions from this plugin:

- `vn_preview_query_len` / `vn_preview_query` — the page's `location.search`;
  Rust parses `?scene=<id>` and optional `?step=<stable step id>`.
- `vn_preview_stuck(scene)` — called when `Story::stuck_at()` stops the story.
- `vn_preview_end()` — called on a normal ending.
- `vn_preview_error(message)` — called when the requested scene/step cannot
  start; the editor shows the message instead of an empty preview.

The plugin forwards them to the parent frame as
`postMessage({type:"vn-preview-stuck", scene})` / `{type:"vn-preview-ended"}` /
`{type:"vn-preview-error", message}` and also calls
`window.__VN_PREVIEW_ON_STUCK?.(scene)` / `window.__VN_PREVIEW_ON_END?.()` /
`window.__VN_PREVIEW_ON_ERROR?.(message)` for the wrapper. Exported games with no
query string behave exactly as before. `window.vnPreviewNotifyStuck(scene)` /
`window.vnPreviewNotifyEnd()` / `window.vnPreviewNotifyError(message)` are
exposed so tests can drive the bridge directly.
