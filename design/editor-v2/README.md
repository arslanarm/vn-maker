# Editor v2 mockups

Source of the pictures on the wiki page `design/editor-v2` (task #4d8vt95b). Design only: nothing here
is imported by the editor, and the PNGs are not committed.

## Regenerate

```
cd vn-editor/ui && npm ci && cd ../..              # only for Playwright + Chromium
node design/editor-v2/render.mjs                   # all frames and storyboards, plus SHA256SUMS
node design/editor-v2/render.mjs --only 04,board-b # ids by prefix
node design/editor-v2/render.mjs --out /some/dir   # default: screenshots/editor-v2 (gitignored)
```

No server and no port is used: files are served through Playwright routing. The command exits with 1 if
a label does not fit its control, a panel overflows, a file is missing, or a `-ru` frame has a string
without a Russian text in `src/ru.mjs`.

`capture-current.mjs` takes the "before" screenshots of today's editor. It needs the browser mock:
`npm run build:mock && npm run preview` in `vn-editor/ui` with `SWARM_PORT_BASE` set.

## Files

| File | What it draws |
| --- | --- |
| `src/ui.mjs` | the shell (top bar, rail, stage, panel, strip) and the parts every frame shares |
| `src/game.mjs` | a stand-in for the real player at 1280×720, with the default theme geometry |
| `src/story.mjs` | frames 01–11 |
| `src/screens.mjs` | frames 12–15 |
| `src/other.mjs` | frames 17–24 |
| `src/controls.mjs` | the control vocabulary: one control per kind of setting |
| `src/inspector.mjs` | frames 16 and 25–28: all settings, inspector, font picker, search, control sheet |
| `src/boards.mjs` | storyboards A–D |
| `src/ru.mjs` | Russian strings |

## Licences

| What | Source | Licence |
| --- | --- | --- |
| `fonts/golos-text-*.woff2` | Golos Text, from `@fontsource-variable/golos-text` 5.3.1 | OFL 1.1 (`fonts/GolosText-OFL.txt`) |
| `icons/*.svg` | Lucide, from `lucide-static` 1.93.0 | ISC (`icons/LICENSE-lucide.txt`) |
| `bg_morning`, `bg_golden`, `mars_morning`, `mars_proud` | used from `examples/last-sunbeam` | CC0 (see its `ASSETS.md`) |
| `anna_smile`, `mira_smile` | used from `examples/demo` | CC0 |
| Liberation Serif (game text) | used from `examples/demo` | OFL 1.1 |

The CC-BY pictures of `last-sunbeam` are not used. "Door" and "evening" are CSS crops of the CC0 photo.
