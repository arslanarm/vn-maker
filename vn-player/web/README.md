# `vn-player/web` — web loader for the macroquad spike

Files:

| File | Purpose |
| ---- | ------- |
| `index.html` | canvas + script tags, calls `load("spike.wasm")` |
| `mq_js_bundle.js` | miniquad/macroquad JS glue (WebGL, audio, sapp_jsutils, quad-net) |
| `vn_localstorage.js` | ~30-line raw-pointer localStorage bridge (`vn_local_get` / `vn_local_set`) |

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
macroquad 0.4.16's bundle (see `reports/macroquad-spike`). On native the spike
uses a plain JSON file in a per-user directory instead.

## Build and run

The spike embeds its assets with `include_bytes!`, so only the `.wasm` is needed
next to `index.html`:

```sh
cargo build -p vn-player --features runtime --example spike \
    --target wasm32-unknown-unknown --release
cp target/wasm32-unknown-unknown/release/examples/spike.wasm vn-player/web/
(cd vn-player/web && python3 -m http.server "$SWARM_PORT_BASE")
# open http://127.0.0.1:$SWARM_PORT_BASE/ — click once to unlock audio
```

`--allow-undefined` is set for wasm32 in `.cargo/config.toml`. Stop the server
when done. `vn-player/web/*.wasm` is gitignored.
