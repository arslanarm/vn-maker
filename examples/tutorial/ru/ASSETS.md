# Tutorial asset licences

Every asset in `examples/tutorial/en` and `examples/tutorial/ru` is copied
unchanged from `examples/demo` (same files, same licences). Add a row per file:
relative path, where it came from, and its licence.

| File | Source | Licence |
| ---- | ------ | ------- |
| `assets/images/bg_rooftop.png` | Copied from `examples/demo` — generated placeholder (solid sky gradient) | CC0 |
| `assets/images/bg_hallway.png` | Copied from `examples/demo` — generated placeholder (solid corridor gradient) | CC0 |
| `assets/images/anna_neutral.png` | Copied from `examples/demo` — generated placeholder (solid figure on a transparent background) | CC0 |
| `assets/images/anna_smile.png` | Copied from `examples/demo` — generated placeholder (solid figure on a transparent background) | CC0 |
| `assets/images/theme_panel.png` | Copied from `examples/demo` — self-made 9-slice warm dialogue frame, 384×384 (4× of 96; 24-unit slice margins, transparent centre) — Pillow | CC0 |
| `assets/images/theme_button.png`, `theme_button_hover.png`, `theme_button_pressed.png` | Copied from `examples/demo` — self-made 9-slice warm button normal/hover/pressed, 384×224 (4× of 96×56; 16-unit slice margins) — Pillow | CC0 |
| `assets/audio/theme.ogg` | **“Crystal Cave”** by cynicmusic, 49.6 s loop; source `https://opengameart.org/content/crystal-cave-song18` (`song18.mp3`, 128 kbps). Transcoded MP3→OGG by `vn-export` (no other edits). Copied from `examples/demo`. | CC0 |
| `assets/audio/door_close.ogg` | From **“100 CC0 SFX”** by rubberduck, `door_close_01.ogg`; source `https://opengameart.org/content/100-cc0-sfx` (`100-CC0-SFX.zip`). Copied from `examples/demo`. | CC0 |
| `assets/audio/ui_click.ogg` | **Kenney “UI Audio”** pack (`Audio/click2.ogg`, 0.056 s, recorded sample); source `https://kenney.nl/assets/ui-audio`, file renamed only. Pack licence: `assets/audio/Kenney-UI-Audio-LICENSE.txt`. Copied from `examples/demo`. | CC0 |
| `assets/fonts/LiberationSerif-Regular.ttf` | **Liberation Serif 2.1.5** (Digitized data © 2010 Google for Arimo/Tinos/Cousine, © 2012 Red Hat for Liberation), from https://github.com/liberationfonts/liberation-fonts/releases/tag/2.1.5. Used as the tutorial theme `ui`+`name` font (Latin + Cyrillic). Copied from `examples/demo`. | SIL OFL 1.1 (`assets/fonts/LiberationSerif-LICENSE.txt`, upstream LICENSE) |

The images are existing demo placeholders; the audio comes from the OpenGameArt
CC0 sources listed above (authors: cynicmusic, rubberduck; Kenney UI Audio);
no audio is generated for this tutorial.
