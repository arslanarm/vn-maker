# Demo project

`examples/demo` stays exportable as-is: `screens.json` contains only the
achievements (gated by `achievements_version`).

The full screens demo content (splash, Help, Credits and `extras_order`) lives in
`screens.full.json` because `screens_version` stays 0 until the jukebox task.
To play or screenshot the full screens, copy the demo to a temporary folder and
swap the full file in as `screens.json` before packing:

```
cp -r examples/demo /tmp/demo-screens
cp /tmp/demo-screens/screens.full.json /tmp/demo-screens/screens.json
cargo run -p vn-export --example pack -- /tmp/demo-screens dist/screens-demo.vnb
cargo run -p vn-player --features runtime --release -- dist/screens-demo.vnb
```

`vn-player/tests/demo_screens.rs` does the same copy-and-swap before packing.
