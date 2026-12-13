# Bundled font licence and provenance

`NotoSansCJKsc-subset.otf` is a subset of **Noto Sans CJK SC**, used as the
player's single dialogue/UI face (macroquad has no font fallback, so one face
must cover Latin, Cyrillic and CJK).

| File | Source | Licence |
| ---- | ------ | ------- |
| `NotoSansCJKsc-subset.otf` | Noto Sans CJK SC (Adobe/Source Han Sans derived), subset with `fonttools pyftsubset` | SIL OFL 1.1 (`OFL.txt`, shipped with exported games) |

- **Coverage (wave 3, placeholder):** ASCII/Latin, basic Cyrillic, and the
  characters used by the demo/spike text (Cyrillic + a small set of common CJK
  ideographs and CJK punctuation). It is **not** a full CJK font: characters
  outside this subset render blank.
- **Wave 4:** `vn-export` subsets the full Noto Sans CJK SC to exactly the
  characters a project uses and ships `OFL.txt` plus a broad "common" subset for
  the editor preview. When a bundle carries its own font, the player will use it
  instead of this bundled placeholder (see `decisions`).
- The OFL reserved-font-name and copyright notice are in `OFL.txt`; keep it
  alongside the font in every exported game.
