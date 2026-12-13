# VN-Maker editor (wave 5)

Tauri 2 desktop editor: `src-tauri/` (Rust commands over `vn-core`/`vn-export`,
active-project state, dialog plugin only) and `ui/` (React + TypeScript + Vite +
Zustand). The same UI runs in a plain browser against a mocked command layer
seeded from `examples/demo` and the real `vn-core` wasm validator.

See `spec/editor` for the contract and `how-to-run` for the commands.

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

Browser mock (QA): see `how-to-run` → Editor (`npm run dev`, `npm run build:mock`,
`SWARM_PORT_BASE=... npm run e2e`).
