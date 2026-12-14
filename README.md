# VN-Maker

A desktop editor that lets artists make visual novels without writing code, and
exports each novel as a native game for Windows, Linux and macOS and as a browser
game. Rust is the main language.

## Workspace layout

```
vn-core/     project format, validation, story state machine, saves (pure Rust, no I/O)
vn-player/   macroquad game runtime (native + wasm32); loads a bundle and plays it
vn-export/   packs a project + assets into a bundle with a prebuilt player per target
vn-editor/   Tauri 2 editor app (wave 5; placeholder for now)
examples/    sample novels and asset licences
scripts/     check.sh — the full CI-shaped check
```

See the project wiki for the architecture, plan and decisions.

## Author guide

- [Styled text, scene effects, inserts and captions](docs/authoring-text-and-effects.md)

## Check (must pass before review)

```
scripts/check.sh
```

This runs `cargo fmt --check`, `cargo clippy --workspace --all-targets -- -D warnings`
and `cargo test --workspace`, plus the editor UI checks once `vn-editor/ui` exists.

## Licence

Licensed under either of MIT or Apache-2.0, at your option. See `LICENSE-MIT` and
`LICENSE-APACHE`.
