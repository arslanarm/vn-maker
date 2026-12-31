# Bundled style presets

Six original, asset-free look presets for VN-Maker's style gallery (wave 8,
`spec/editor-visual-customize` §3D). Each `.vnstyle.json` file carries metadata
and a partial theme patch with colours, borders, opacities, sizes, spacing and
button styles only: no images, audio, fonts or placement data.

All six presets are released under **CC0 1.0 Universal** (public domain
dedication), authored for VN-Maker. UI display names are translated in the
editor catalogue; the files keep canonical English `name`/`description`.

| File | Id | Name |
| ---- | -- | ---- |
| `classic_night.vnstyle.json` | `classic_night` | Classic Night |
| `paper.vnstyle.json` | `paper` | Paper |
| `high_contrast.vnstyle.json` | `high_contrast` | High Contrast |
| `warm_ink.vnstyle.json` | `warm_ink` | Warm Ink |
| `mono.vnstyle.json` | `mono` | Mono |
| `arcade_blue.vnstyle.json` | `arcade_blue` | Arcade Blue |

`previous/` keeps every version that was shipped earlier, so the editor knows a
game that wears one and offers the new look: `<id>.vnstyle.json` is the first
version, `<id>.2.vnstyle.json` the second. When a preset changes, copy the
shipped file there under the next number and add it to `PREVIOUS` in
`vn-core/src/style_versions.rs`.
