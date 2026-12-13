# Demo asset licences

Every asset shipped in a demo/scene must be listed here so exports stay licence-clean.
Add a row per file: relative path, where it came from, and its licence.

| File | Source | Licence |
| ---- | ------ | ------- |
| `assets/images/bg_rooftop.png` | Generated placeholder (solid sky gradient) | CC0 |
| `assets/images/anna_neutral.png` | Generated placeholder (solid figure on a transparent background) | CC0 |
| `assets/images/anna_smile.png` | Generated placeholder (solid figure on a transparent background) | CC0 |
| `assets/images/bg_hallway.png` | Generated placeholder (solid corridor gradient) | CC0 |
| `assets/images/mira_neutral.png` | Generated placeholder (solid figure on a transparent background) | CC0 |
| `assets/images/mira_smile.png` | Generated placeholder (solid figure on a transparent background) | CC0 |
| `assets/images/theme_panel.png` | Self-made 9-slice warm dialogue frame, 384×384 (4× of 96; 24-unit slice margins, transparent centre) — Pillow | CC0 |
| `assets/images/theme_button*.png` | Self-made 9-slice warm button normal/hover/pressed, 384×224 (4× of 96×56; 16-unit slice margins) — Pillow | CC0 |
| `assets/audio/theme.ogg` | **“Crystal Cave”** by cynicmusic, 49.6 s loop; source `https://opengameart.org/content/crystal-cave-song18` (`song18.mp3`, 128 kbps). Transcoded MP3→OGG by `vn-export` (no other edits). | CC0 |
| `assets/audio/chime.mp3` | **“Completion Sound”** by Brandon Morris (submitted by HaelDB); source `https://opengameart.org/content/completion-sound` (`completetask_0.mp3`, 192 kbps 44.1 kHz). Kept as MP3 so the demo exercises the export MP3→OGG path. The page is dual-licensed **OGA-BY 3.0 / CC0**; used here under **CC0**. | CC0 |
| `assets/audio/door_open.ogg` | From **“100 CC0 SFX”** by rubberduck, `door_open.ogg`; source `https://opengameart.org/content/100-cc0-sfx` (`100-CC0-SFX.zip`). | CC0 |
| `assets/audio/door_close.ogg` | Same pack: `door_close_01.ogg`; source `https://opengameart.org/content/100-cc0-sfx`. | CC0 |
| `assets/audio/ui_click.ogg` | **Kenney “UI Audio”** pack (`Audio/click2.ogg`, 0.056 s, recorded sample); source `https://kenney.nl/assets/ui-audio` (download pack), file renamed only. Pack licence: `assets/audio/Kenney-UI-Audio-LICENSE.txt`. Used by the theme's button `click` sounds; hover is silent. | CC0 |
| `assets/fonts/LiberationSerif-Regular.ttf` | **Liberation Serif 2.1.5** (Digitized data © 2010 Google for Arimo/Tinos/Cousine, © 2012 Red Hat for Liberation), from https://github.com/liberationfonts/liberation-fonts/releases/tag/2.1.5. Used as the demo theme `ui`+`name` font (Latin + Cyrillic). | SIL OFL 1.1 (`assets/fonts/LiberationSerif-LICENSE.txt`, upstream LICENSE) |

The image placeholders were generated locally (Python standard library `zlib`);
they contain no third-party material. The audio comes from OpenGameArt CC0
sources listed above (authors: cynicmusic, Brandon Morris/HaelDB, rubberduck);
the demo's total audio is ~596 KB, under the ~3 MB budget.