# Demo project

`examples/demo` is the full demo used by tests and screenshots and exports as-is:
`screens.json` contains the splash, Help, Credits, `extras_order`, Jukebox tracks
and achievements (`screens_version: 1`).

The Jukebox tracks reuse the demo's existing CC0 audio listed in `ASSETS.md`:
- `Crystal Cave` (`assets/audio/theme.ogg`, loops);
- `Completion Sound` (`assets/audio/chime.mp3`, requires the `rooftop_talk`
  achievement, so it shows as locked/`???` until that achievement unlocks).

`theme-adv.json` is the same theme switched to ADV dialogue + the drawer quick
menu for trying those features (see `docs/authoring-screens.md`).

Pack/run normally:

```
cargo run -p vn-export --example pack -- examples/demo dist/screens-demo.vnb
cargo run -p vn-player --features runtime --release -- dist/screens-demo.vnb
```
