# Player performance harness (blur 12 / 24 / off, 1080p)

Reproducible benchmark for scene-effect background blur on the native player and
the web (wasm) build. Fixture: `scripts/perf/fixture/` — project v7 with three
scenes (`perf_off`, `perf_blur12`, `perf_blur24`) showing the same 1280×720
background with `scene_effect.blur` set to 0/12/24. The benchmark viewport and
native window are **1920×1080**.

> **GPU vs software:** on the CI/QA box there is no usable GPU (`/dev/dri` has
> only a server `mgag200` VGA device, no `renderD128`). Chromium falls back to
> `ANGLE (…SwiftShader…)` and the native player runs on Xvfb + Mesa software
> (llvmpipe). The numbers measured there are **software-renderer numbers, not
> representative of a GPU**. Use a machine with a real GPU
> (`PERF_CHROMIUM_PATH` / `--renderer-args` to select a GPU browser and a
> display/GPU for the native run) to get GPU numbers with the same scripts.

## 1. Prepare the fixture and builds

From the repo root:

```sh
scripts/build-player.sh linux web
cargo build -p vn-export --example pack
target/debug/examples/pack scripts/perf/fixture dist/perf/game.vnb

mkdir -p dist/perf/web
cp dist/templates/web/index.html dist/templates/web/mq_js_bundle.js \
   dist/templates/web/vn_localstorage.js dist/templates/web/vn_screenshot.js dist/templates/web/vn_preview.js \
   dist/templates/web/vn-player.wasm dist/perf/web/
cp dist/perf/game.vnb dist/perf/web/game.vnb
```

`dist/` is gitignored. No absolute paths or `/tmp` paths are stored in the
scripts; all defaults are relative to the repo root.

## 2. Web (wasm) measurement

```sh
SWARM_PORT_BASE=22000 node scripts/perf/perf_web.mjs
```

- Defaults: `--width 1920 --height 1080 --seconds 5`, scenes
  `perf_off,perf_blur12,perf_blur24`, output `dist/perf/web-perf.json`, web dir
  `dist/perf/web`, port from `--port` / `SWARM_PORT_BASE` (default 22000).
- By default it launches the repo's Playwright Chromium with
  `--use-angle=swiftshader` (software WebGL). Set `PERF_CHROMIUM_PATH` to a
  GPU-enabled Chrome/Chromium and/or `--renderer-args "--use-gl=angle --use-angle=gl --enable-gpu"`
  (or whatever flags enable the GPU on that machine) to measure a real GPU. The
  script prints the actual WebGL renderer string next to the result.
- The script starts its own `python3 -m http.server` on the chosen port and stops
  it when finished. Only use a port from your own allowed range.
- FPS is measured with `requestAnimationFrame` over 5 s of steady state after a
  3 s load/settle.

## 3. Native (Linux) measurement

Headless box (Xvfb + Mesa software):

```sh
xvfb-run -a --server-args="-screen 0 1920x1080x24" \
    python3 scripts/perf/native_perf.py
```

On a real display/GPU, run the same command without `xvfb-run` (the script
resizes the player window to 1920×1080):

```sh
python3 scripts/perf/native_perf.py
```

- Defaults: `--player dist/templates/linux/vn-player --bundle dist/perf/game.vnb
  --out dist/perf/native --width 1920 --height 1080 --seconds 5`.
- The script builds `scripts/perf/swapshim.c` (LD_PRELOAD shim counting
  `glXSwapBuffers` with CLOCK_MONOTONIC timestamps), starts the player per scene,
  resizes its window to 1920×1080, waits 1.5 s, counts swaps over 5 s of steady
  state and writes `dist/perf/native/native-perf.json` plus (if ImageMagick
  `import` is available) one screenshot per scene.
- Requirements: Python 3 with `python-xlib`, `cc`/`gcc`, `xvfb-run` for headless
  runs. The native player expects an audio device; on boxes without ALSA it
  logs a non-fatal audio-thread panic and keeps rendering (the benchmark still
  works).

## 4. Reading the numbers (QA reference, software GL only)

Measured on the QA box (no GPU): native = Xvfb 1920×1080 + Mesa software; web =
Chromium headless 1920×1080 + SwiftShader:

| scene | native fps / avg / p95 | web fps / avg / p95 |
| --- | --- | --- |
| perf_off | 62.5 / 16.0 ms / 18.7 ms | 8.5 / 118.0 ms / 300.0 ms |
| perf_blur12 | 26.3 / 38.0 ms / 42.1 ms | 6.5 / 153.1 ms / 600.1 ms |
| perf_blur24 | 20.8 / 48.1 ms / 51.8 ms | 6.1 / 163.9 ms / 1266.6 ms |

(An earlier run of the larger QA fixture measured native 57.9 / 25.8 / 20.9 fps
and web 3.6 / 1.6 / 1.2 fps; software numbers vary with machine load and
headless Chromium throttling, which is another reason to treat them only as a
qualitative signal.)

Blur is really applied (background edge-energy drops from 2.77 to 0.78/0.86).
On software rendering background blur 12/24 is expensive (native roughly halves
to a third of the no-blur frame rate, web is dominated by 1080p software
rasterisation); for low-end/software targets authors are advised to use blur 0
(default) or a small radius, and to keep in mind that reduce-motion/skip make
effects and transitions instant. Always take a GPU measurement before drawing
hardware conclusions.
