# `vn-player/web` — web loader for the player

Files:

| File | Purpose |
| ---- | ------- |
| `index.html` | canvas + script tags, calls `load("vn-player.wasm")` |
| `mq_js_bundle.js` | miniquad/macroquad JS glue (WebGL, audio, sapp_jsutils, quad-net) |
| `vn_localstorage.js` | ~30-line raw-pointer localStorage bridge (`vn_local_get` / `vn_local_set`) |

The player fetches `game.vnb` (a packed bundle, see `spec/bundle-format`) from
the same directory once it starts, so the served folder needs `index.html`,
`vn-player.wasm` and `game.vnb` together.

## Vendored JavaScript

`mq_js_bundle.js` is vendored from **macroquad 0.4.16**
(<https://github.com/not-fl3/macroquad>), MIT/Apache-2.0. One local patch was
applied in the quad-net plugin:

```diff
- register_plugin = function (importObject) { … }
+ window.register_plugin = function (importObject) { … }
```

Without it the strict-mode script throws `ReferenceError: register_plugin is not
defined`. The same note is at the top of the file; keep it when upgrading
macroquad and re-apply the patch.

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
