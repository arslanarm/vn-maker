# VN-Maker

A desktop editor that lets artists make visual novels without writing code, and
exports each novel as a native game for Windows and Linux and as a browser game
(a macOS export target exists, but CI no longer builds macOS templates or editor
builds). Rust is the main language.

## Workspace layout

```
vn-core/     project format, validation, story state machine, saves (pure Rust, no I/O)
vn-player/   macroquad game runtime (native + wasm32); loads a bundle and plays it
vn-export/   packs a project + assets into a bundle with a prebuilt player per target
vn-editor/   Tauri 2 editor app (wave 5; placeholder for now)
examples/    sample novels and asset licences
scripts/     check.sh — the full CI-shaped check; build-core-wasm.sh — generates editor wasm
```

See the project wiki for the architecture, plan and decisions.

## Prerequisites

- Rust stable with `rustup target add wasm32-unknown-unknown`
- `cargo install wasm-bindgen-cli --version 0.2.130` (pinned to the version used by CI)
- Node.js 22

The editor's `vn_core` wasm and JS/d.ts glue are **generated at build time** into
`vn-editor/ui/src/wasm/` (gitignored), never committed. `scripts/build-core-wasm.sh`
is the single builder; `npm run dev`/`npm run build`/`npm test`/Playwright,
`scripts/check.sh`, CI and Tauri (through npm `prebuild`) call it automatically.

## Author guide

- [Getting around the editor: scenes, map, library](docs/authoring-editor.md)
- [Styled text, scene effects, inserts and captions](docs/authoring-text-and-effects.md)
- [Animated images and talking animations](docs/authoring-animated-assets.md)
- [Placing and sizing characters](docs/authoring-characters.md)
- [Transitions: scene, background, characters and inserts](docs/authoring-transitions.md)
- [Hotspots and investigation mode](docs/authoring-hotspots.md)
- [Screens: look, styles, Extras, Jukebox and achievements](docs/authoring-screens.md)

## Check (must pass before review)

```
scripts/check.sh
```

This runs formatting, clippy, workspace tests, builds the editor wasm, checks
licences/fixtures, and runs the editor UI TypeScript/Vitest checks.

## Editor

```
cd vn-editor/ui
npm ci
npm run dev      # predev seeds the mock demo and builds the wasm validator
```

## Licence

Licensed under either of MIT or Apache-2.0, at your option. See `LICENSE-MIT` and
`LICENSE-APACHE`.
