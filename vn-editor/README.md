# VN-Maker editor (wave 5)

Tauri 2 desktop editor: `src-tauri/` (Rust commands over `vn-core`/`vn-export`,
active-project state, dialog plugin only) and `ui/` (React + TypeScript + Vite +
Zustand). The same UI runs in a plain browser against a mocked command layer
seeded from `examples/demo` and the real `vn-core` wasm validator.

See `spec/editor` for the contract and `how-to-run` for the commands.

## Export templates

Production builds bundle `dist/templates/{linux,windows,web}` as the Tauri
`templates` resource; the macOS export target is listed but shows the plain
"template missing" message because CI no longer builds a macOS template; the host searches resources, `VN_EDITOR_TEMPLATES`, then
`dist/templates` in the source checkout (manifest and cwd ancestors). A debug
build from source offers **Build templates** in the Export screen when templates
are missing/stale; release builds do not, because the templates are inside the
app.

## Dev server ports

`src-tauri/tauri.conf.json` has a **non-routable** `devUrl` placeholder
(`http://127.0.0.1:0`). It exists only so a debug `tauri::generate_context!`
builds on a clean checkout where the gitignored `ui/dist` is absent.

Always start the desktop app with:

```
SWARM_PORT_BASE=... npm run tauri:dev
```

That script starts Vite on `SWARM_PORT_BASE` with `strictPort` and overrides the
dev URL via `tauri dev --config '{"build":{"devUrl":"http://127.0.0.1:<port>"}}'`.
A bare `cargo tauri dev` fails on the placeholder instead of silently binding a
shared port.

## Linux / Wayland

On Linux the host sets `WEBKIT_DISABLE_DMABUF_RENDERER=1` before WebKitGTK
starts, unless you already set that variable. It avoids the known DMA-BUF
renderer crash on Wayland (`Gdk-Message: Error 71 (Protocol error) dispatching to
Wayland display.`, often on NVIDIA) and does nothing on X11. Set your own value
(e.g. `WEBKIT_DISABLE_DMABUF_RENDERER=0`) to override it. If the window still
fails on Wayland, run through XWayland with `GDK_BACKEND=x11`.

## When the editor's page crashes

The host loads the page again, opens the project and brings back the unsaved
edits; the third crash within two minutes asks what to do instead
(`src-tauri/src/page_crash.rs`). On Linux the editor and its web processes leave
no crash reports (apport, systemd-coredump) by default, because the window stays
frozen while the system collects one. To look into a crash, start the editor with
`VN_EDITOR_CORE_DUMPS=1`. Programs the editor opens keep the system's setting.

Browser mock (QA): see `how-to-run` → Editor (`npm run dev`, `npm run build:mock`,
`SWARM_PORT_BASE=... npm run e2e`).


## Linux audio preview requirements

The editor creates no media element until the artist presses Play on an audio
asset, and first asks the host probe (`audio_preview_support`) whether
`autoaudiosink` plus a real audio sink plugin are installed. On Linux without
them Play shows the warning below and never touches WebKit's media stack. Playback still goes through WebKitGTK/GStreamer, so audio preview needs
the base and good plugin sets:

- Arch: `sudo pacman -S gst-plugins-base gst-plugins-good` (plus
  `gst-plugin-pipewire` on a PipeWire desktop).
- Debian/Ubuntu: `sudo apt install gstreamer1.0-plugins-base
  gstreamer1.0-plugins-good` (the `.deb` declares both as dependencies).

When the probe reports no audio output the preview shows "Audio preview is
unavailable. Install the GStreamer base and good plugins…" immediately and
never creates a media element; selecting assets in the picker never touches
GStreamer either.

The AppImage is built with `bundle.linux.appimage.bundleMediaFramework: true`,
so it ships the GStreamer libraries/plugins it needs and its AppRun hook points
the bundled WebKit at `$APPDIR/usr/lib/gstreamer-1.0`; the probe checks those
bundled dirs and never the host's plugins. The `.deb` instead depends on the
system `gstreamer1.0-plugins-base`/`-good`.
