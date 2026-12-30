# AGENTS.md

Guidance for AI coding agents (and humans) working in this repository.
`CLAUDE.md` is a symlink to this file. Keep one source of truth here.

## What this is

VN-Maker is a desktop editor that lets artists make visual novels **without writing code**.
It exports each novel as a native game for Windows, Linux and macOS (macOS export code stays, but CI no longer builds macOS player templates or editor installers; any macOS build is unsigned and local)
and as a browser game. Rust is the main language. Almost everything in the game's look must be
customisable by the artist through forms (theme), never code.

## Workspace layout

```
vn-core/        project format, validation, story state machine, saves, rich text (pure Rust, no I/O frameworks)
vn-core-wasm/   wasm-bindgen wrapper of vn-core for the editor UI (generated into vn-editor/ui/src/wasm/, gitignored)
vn-player/      macroquad runtime (native + wasm32): menus, saves, transitions, hotspots, screens
vn-export/      packs a project into game.vnb and combines it with prebuilt player templates; vn-export-cli
vn-editor/      Tauri 2 host (src-tauri/) + React/TypeScript/Vite/Zustand UI (ui/)
examples/       demo projects (examples/demo is used by tests, smoke and e2e)
scripts/        check.sh, build-player.sh, smoke-*.sh, e2e-export.sh, build-core-wasm.sh, perf/
docs/           author guides (authoring-*.md)
```

`vn-core` is the dependency root. Everything else depends on it. Keep it pure and heavily unit-tested.

## Commands

```
scripts/check.sh                 # the full check: fmt, clippy -D warnings, tests, licence guard, wasm build, UI tsc/vitest
scripts/e2e-export.sh            # required for vn-player / vn-export changes
scripts/build-player.sh linux web windows   # player templates into dist/templates/<target>/
cargo test -p vn-player --features runtime  # runtime unit tests
cd vn-editor/ui && npm ci && npm run e2e    # editor Playwright (webServer rebuilds the mock first)
```

Toolchain: pinned by `rust-toolchain.toml` (targets wasm32-unknown-unknown, x86_64-pc-windows-gnu).
`wasm-bindgen-cli` must match `Cargo.lock` (0.2.130). Node 22. Headless windowed runs: `xvfb-run -a`.
The generated `vn-editor/ui/src/wasm/` is never committed.

## Hard rules

- **Licences.** Only dependencies and assets whose licence allows commercial use and redistribution in
  exported games. Code: MIT, Apache-2.0, BSD, zlib, ISC, Unicode-style licences. Assets: CC0, CC-BY (with
  credit). Fonts: OFL. **No GPL/LGPL anywhere** (player, export, editor). MPL-2.0 is allowed only as a
  transitive dependency of `vn-editor` (listed in the editor's `THIRD_PARTY.txt`), never in `vn-player`.
  `scripts/check.sh` runs the licence guard. Demo audio must be real CC0 samples with sources in `ASSETS.md`,
  never generated test tones.
- **Git.** Work on your own branch `swarm/<handle>`. Never push to `main`, never `--force`, never rewrite
  history, never create or delete tags (`v*` tags are the owner's). Merges happen only through Swarm
  review → approve. Don't touch other agents' branches or the main checkout.
- **Ports.** Dev servers use only `SWARM_PORT_BASE … SWARM_PORT_BASE+SWARM_PORT_COUNT-1` with strict ports.
  Never 8090/8091, 5173 or a fixed 1420 (Tauri dev takes its URL from `SWARM_PORT_BASE` via
  `npm run tauri:dev`). Stop what you start.
- **Signing.** Windows/macOS code signing and notarisation need the owner's certificates. Document the
  steps, don't attempt them. No GitHub Releases from CI.
- **No secrets or personal data** in commits, logs or requests to external services. No absolute home
  paths in scripts or e2e (`scripts/check-absolute-paths.sh`).
- **Disk.** The machine's disk is shared and fills up. Delete workspaces you no longer use, only your own:
  - extra git worktrees and scratch clones: trial merges, old-sha checkouts, perf copies. Use
    `git worktree remove <path>`, then `git worktree prune`;
  - export/unpack folders, extracted AppImages and old screenshots under `/tmp` or your worktree;
  - each copy's own `target/`. If your worktree's `target/` grows over ~15 GB (`du -sh target`), run
    `cargo clean`.

  Clean up when the task is handed in, and at the latest when it is merged. Keep only your own
  `worktrees/<project>/<handle>` checkout. Never delete another agent's files or the main checkout.

## Format and compatibility

- Data files are human-readable JSON (diff-friendly). Writers are canonical and omit defaults. Unknown keys
  are rejected. Every format change comes with a migration and fixtures.
- Versioned pieces: project `format_version`, `theme_version`, `screens.json` `screens_version`,
  persistent data, save slots. Old projects must open and look unchanged.
- **Template gates.** `template.json` carries per-feature gates (`animations_version`, `screens_version`,
  `hotspots_version`, `achievements_version`, `player_fonts_version`, …) from
  `vn-player/src/supported_versions.rs`. Export refuses older templates with a plain message. Add a **narrow
  gate per feature** rather than raising a broad one early.
  A new theme field also gets a row in `vn-core/src/theme_gates.rs` and a name in `i18n.ts`
  (`preview.oldTemplates.gate.*`): export takes the needed version from there, and the editor's preview
  leaves the field out for an older player and names it.

## Player (vn-player) conventions

- One geometry function per screen/block gives draw, hit-test and keyboard-focus rectangles. Input
  must never drift from drawing.
- Buttons show Pressed while held and act on **release** over the same button. Keyboard activation is instant.
  A click on UI never advances the story.
- Reduce motion and skip make animations/transitions instant. Esc/F5/F9/save settle running
  transitions first. Rollback (PageUp/wheel-up) settles a skippable transition and then rolls back, and is
  **refused** during a non-skippable one. Only skippable work can be finished by a click.
- Never delete a texture/render target already queued for drawing in the current frame (web:
  "glBindTexture … deleted texture"). Defer the drop to the start of the next frame. Render targets come
  from the shared pool.
- Render targets sampled through `Camera2D::from_display_rect` are Y-flipped in macroquad 0.4. Check
  orientation in screenshots.
- Put decisions in small **pure functions with tests** (input → intent, resolution step > theme > default,
  visibility rules), not only in drawing code.
- Must work on native and wasm/web (localStorage ≈ 5 MB; thumbnails are byte-capped).

## Editor conventions

- The editor UI runs in Tauri and in a plain browser against an in-memory mock with the real `vn-core`
  wasm validator (what Playwright uses). E2E tests wait on store/DOM state, never fixed timeouts.
- Editor UI is translated (en/ru). Game content and theme strings are not translated by the editor.
- The editor preview uses the same player as exported games.

## Before handing in

1. `git fetch && git merge origin/main` into your branch. A clean merge-tree does not catch semantic
   conflicts, so also check that `git merge-tree --write-tree origin/main HEAD` is clean.
2. `scripts/check.sh` (+ `scripts/e2e-export.sh` for player/export changes) on the merged result.
3. A clean `git status`, and `git diff origin/main HEAD --stat` where every listed file is mentioned in the
   hand-in.
4. `git grep -n` every test and symbol you claim.
5. Screenshots for visual changes: native + web, **captured after your last commit**, with sha256.
   Copying older files does not count. Screenshots go to the task thread, not git.
6. Green GitHub CI on your pushed head (`ci.yml` runs on push), + Player templates (`templates.yml`) for
   vn-player/vn-export changes. For editor/Tauri changes also Editor installers. `editor.yml` does **not**
   run on push: start it with `gh workflow run editor.yml --ref swarm/<handle>`.
7. Every "Done when" item with its proof. Do exactly what the task says. Ask before deviating.
8. Delete the scratch worktrees, copies and `/tmp` folders you made for this task (see **Disk**), and say so in
   the hand-in.

Wiki-only tasks are handed in without a head. If the reviewer needs to re-check the same head (e.g. only
screenshots were re-taken), post the proof in the thread and ask for an LGTM naming the full sha. Don't make
empty commits.

If you fix a bug listed under "Known issues (being fixed)" in an author guide, remove its line.

## Where to read more

The project wiki (Swarm) has the authoritative `how-to-run`, `plan`, `decisions`, `architecture` and the
specs (`spec/project-format`, `spec/bundle-format`, `spec/theme`, `spec/screens`, `spec/transitions`,
`spec/hotspots`, …). Author-facing docs live in `docs/`.
