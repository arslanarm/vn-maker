# Tutorial project — "Your First VN" / «Ваша первая новелла»

A tiny four-scene visual novel that teaches the editor in about ten minutes.
It is an ordinary VN-Maker project (format 7, theme v3, no positioning/toasts
baseline) with two language variants that share scene/step IDs and assets:

```
examples/tutorial/
  en/   project "Your First VN"   (game_id tutorial_en, Anna speaks English)
  ru/   project «Ваша первая новелла» (game_id tutorial_ru, Анна говорит по-русски)
  ASSETS.md   source + licence for every copied asset (also copied into each variant)
```

The editor bundles both variants as read-only resources, copies the variant
matching the editor UI language into `<data dir>/tutorial/project/` on first
start and never edits the originals; `spec/first-run-tutorial` describes the
welcome screen, checklist and reset behaviour.

## Scenes and stable IDs

The checklist baseline in the editor relies on these IDs (§3.3/§5.2 of the spec):

| Scene id | Title (en / ru) | Purpose |
| --- | --- | --- |
| `welcome` | Welcome / «Знакомство» | Change a line, swap the background, meet Scenes |
| `workshop` | Make a Choice / «Выбор» | Add a third option to the choice |
| `gallery` | Make It Yours / «Сделай своим» | Screens → Design: box colour, quick bar, Styles |
| `finale` | Show It Off / «Покажи друзьям» | Press Play, export a web build, wrap up |

Baseline targets:
- `scenes/welcome.json`: background step `bg` (`assets/images/bg_rooftop.png`);
  line step `intro_line` (speaker `anna`).
- `scenes/workshop.json`: choice step `branch` with two valid options
  (`gallery` and `finale`).
- Character `anna`; the theme has no `positioning`/`toasts` fields.

## The eight checklist tasks

1. Change a line (`intro_line` in `welcome`).
2. Add a choice (a third option in `branch` in `workshop`).
3. Swap a background (`bg` in `welcome`, e.g. to `assets/images/bg_hallway.png`).
4. Change the dialogue box colour in Screens → Design (a style change does not tick it).
5. Move the quick bar (Configure…; drag after the C follow-up ships).
6. Apply a style from Styles.
7. Press Play (start the preview).
8. Export a web build.

## Pack and play

From the repository root:

```
cargo run -p vn-export --example pack -- examples/tutorial/en dist/tutorial-en.vnb
cargo run -p vn-player --features runtime --release -- dist/tutorial-en.vnb
```

Or export with the normal editor/CLI:

```
VN_EXPORT_ROOT=$PWD target/debug/vn-export-cli examples/tutorial/en --target web \
  --templates dist/templates --out dist/tutorial-web
```

Tests: `cargo test -p vn-core --test tutorial_example` (canonical project/theme,
validation without issues, identical IDs/asset sets across variants, baseline
keys) and `cargo test -p vn-export --test export examples_tutorial` (both
variants export as-is to web). `scripts/smoke-wasm.sh` validates both variants
through the wasm build too.
