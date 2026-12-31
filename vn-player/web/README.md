# `vn-player/web` — web loader for the player

Files:

| File | Purpose |
| ---- | ------- |
| `index.html` | canvas + loading overlay; starts `vnBundleFetch()` then `load("vn-player.wasm")` |
| `mq_js_bundle.js` | miniquad/macroquad JS glue (WebGL, audio, sapp_jsutils, quad-net) |
| `vn_localstorage.js` | ~30-line raw-pointer localStorage bridge (`vn_local_get` / `vn_local_set`) |
| `vn_screenshot.js` | screenshot download bridge (`vn_screenshot_download`: Blob + `<a download>`) |
| `vn_preview.js` | editor preview bridge: reads `?scene=`/`?step=` and posts stuck/end messages |
| `vn_loader.js` | pure progress formatting helpers for the loading overlay (`vn_loader.test.mjs` tests them with `node --test`) |
| `vn_bundle.js` | streams `game.vnb` with progress and hands the bytes to wasm (`vn_bundle_len` / `vn_bundle_read` / `vn_loader_ready` / `vn_loader_error`) |

The served folder needs `index.html`, `vn-player.wasm`, `game.vnb` and the JS
files together. `index.html` first downloads `game.vnb` with streaming progress
(`fetch` + `ReadableStream`), then loads `vn-player.wasm` with progress, and
hands the bundle bytes to Rust through `vn_bundle.js` (no second network
request). After the wasm copy the JS reference is dropped. The player calls
`vn_loader_ready` after its first presented frame, which hides the overlay.
A failed request (for example 404 on `game.vnb` or the wasm), a player error
before the first frame (damaged bundle, fonts/theme, start story) and uncaught
errors/OOM traps while the overlay is visible all show a plain error and a Reload
button instead of leaving the loading screen. Compressed responses
(`Content-Encoding: gzip`/`br`) report an unknown total, so the bar stays
indeterminate rather than using the compressed `Content-Length`. The overlay colours and optional title background come
from the project theme at export (`title.background_color`, `menus.heading.color`,
`menus.button.normal.border.color` or `menus.button.hover.color`, and
`title.background` only when ≤ 300 KB); exported games keep the defaults
black/white when no theme is set.

## Vendored JavaScript

`mq_js_bundle.js` is vendored from **macroquad 0.4.16**
(<https://github.com/not-fl3/macroquad>), MIT/Apache-2.0. Three local patches
were applied (also recorded in the file header; keep them when upgrading
macroquad):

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
4. `load(url, options)` accepts optional `onProgress(loaded, total)` and
   `onError(error)` callbacks. With `onProgress`, the wasm is fetched with a
   stream reader and compiled/instantiated from the bytes instead of
   `compileStreaming`; an error of the download itself is marked `vnDownload`, so
   the page can advise trying again. Plain `load("vn-player.wasm")` keeps the upstream path.
3. macroquad_audio: a failed `decodeAudioData` no longer hangs startup. WebKitGTK
   without the GStreamer OGG decoder calls the error callback and never loads the
   buffer; quad-snd's `while !is_loaded` then waited forever before the first
   frame (a black preview). The patch marks failed buffers loaded, skips playing
   them with `console.warn`, and counts failures in
   `window.__VN_AUDIO_FAILURE_COUNT`. The Rust player uses that counter (via the
   preview bridge) and a 3 s per-file / 6 s total load timeout to continue
   without sound and warn the editor.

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
- `vn_preview_audio_failed_count()` — number of buffers the browser failed to
  decode (missing OGG/GStreamer plugin, no audio output).
- `vn_preview_audio(message)` — non-fatal audio warning; the editor lists it in
  Problems → Runtime and the game keeps running.

The plugin forwards them to the parent frame as
`postMessage({type:"vn-preview-stuck", scene})` / `{type:"vn-preview-ended"}` /
`{type:"vn-preview-error", message}` / `{type:"vn-preview-audio-warning", message}`
and also calls `window.__VN_PREVIEW_ON_STUCK?.(scene)` /
`window.__VN_PREVIEW_ON_END?.()` / `window.__VN_PREVIEW_ON_ERROR?.(message)` /
`window.__VN_PREVIEW_ON_AUDIO_WARNING?.(message)` for the wrapper. When a
`?scene=` preview has no WebGL context the plugin reports a readable
`vn-preview-error` instead of leaving a black window. Exported games with no
query string behave exactly as before. `window.vnPreviewNotifyStuck(scene)` /
`window.vnPreviewNotifyEnd()` / `window.vnPreviewNotifyError(message)` /
`window.vnPreviewNotifyAudioWarning(message)` are exposed so tests can drive the
bridge directly.

### Frames of a still picture

Drawing a picture that stands still costs several CPU cores without a graphics
card, so a preview page (`?scene=`, `?step=` or `?still=1`) stops its frames.
After every frame it asks the player's `vn_preview_frame_needed()`:

- the player answers from the last frames (did they draw the same picture for
  300 ms?) and from what runs on a clock without showing it yet (Auto, a toast,
  the wait before the credits move…). The decision is `vn-player/src/frame_need.rs`;
- a new thing that moves is noticed by its picture. One that stands for longer
  than 300 ms between two pictures, or waits to begin, needs a flag in `Timed`;
- a message, input, focus or a new size starts the frames again at once, and one
  frame a second is drawn all the same, so nothing stays frozen for good. With
  `?debug_state=1` a change found only by that frame is a console warning: a flag
  is missing in `Timed`;
- the stop is no time for the game: what starts after it runs from its beginning;
- `{type: "vn-preview-rest", rest: true}` from the editor says that nobody sees
  the preview (the "Play from here" window is in use). Then only what is asked for
  is drawn, without the check frame, and what was moving goes on after
  `rest: false` from where it stood. A hidden document or a frame outside the
  view needs no message: the browser gives it no frames.

An exported game's page never asks and draws every frame.

## Language of the loading screen

The words shown until the game starts (and when it can't) follow the page's
`<html lang>`: Russian for `ru`, English for anything else. The export sets it to
the language of the story (`vn-export/src/language.rs`), and `?lang=ru` or
`?lang=en` overrides it: the editor's previews use its own language. All the words
are in `vn_loader.js`. The player's messages for a game that can't start
(`vn-player/src/player_text.rs`) are translated there by their English text; a
test fails when one of them has no translation.

## Still-frame mode (`?scene=&step=&still=1`)

The editor's step preview uses the same web player in still mode:
`player.html?scene=<scene>&step=<step id>&still=1` (audio is implied disabled).
The player starts at that step, draws text fully revealed, camera at its end
values, no timers/typewriter and no audio. It also posts the above
`vn-preview-error`/`vn-preview-ended` messages as usual. The parent can request
another frame with `iframe.contentWindow.postMessage({type: "show_state", scene,
step}, "*")`; `vn_preview.js` updates the query and `?still=1` re-renders the
selected step.
