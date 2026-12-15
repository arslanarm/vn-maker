# vn-core-wasm

`wasm-bindgen` bridge used by the editor's browser mock so Problems runs the
real `vn_core::validate` and `theme::validate` code (no hand-written rules).

Exports (JS, `--target web`):

```ts
validate_project(projectJson: string, assets: string[]): string
validate_theme(themeJson: string, assets: string[]): string
validate_screens(screensJson: string, projectJson: string, assets: string[]): string
canonical_screens(screensJson: string): string
```

The generated web module (default export = `init`, named = the two functions)
ships with `vn-editor/ui/src/wasm/package.json`, so the mock can either
`import init, { validate_project } from "./wasm/vn_core_wasm.js"` and `await init()`,
or import the package name `vn-core-wasm` if the bundler resolves it.

Success is a JSON array of `Issue` (`[]` = clean). Invalid input returns
`{"error": "..."}` rather than throwing. `projectJson` is the wire `Project`
(`{meta, characters, scenes}`); empty or `"null"` theme means no theme.
`validate_screens` validates `screens.json` against the project variables,
conditions and asset paths (empty/`"null"` means no screens file and returns
`[]`). `canonical_screens` returns the canonical `screens.json` writer output
(defaults omitted, trailing newline; `"null"` for absent) or `{"error"}`.

## Build

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.130
scripts/build-core-wasm.sh     # writes gitignored vn-editor/ui/src/wasm/
scripts/smoke-wasm.sh          # compares wasm vs native on examples/demo and broken-project (incl. screens)
```

The generated JS/wasm is committed so the mock works without the CLI; rerun the
build and commit after changing this crate or validation and update `how-to-run`.
