# Generated TypeScript bindings

These files are generated from `vn-core` by [`ts-rs`](https://github.com/Aleph-Alpha/ts-rs)
(the optional `ts` cargo feature). Do not edit them by hand.

Regenerate after changing `vn_core::Project`, `Step` or `validate::Issue`:

```sh
cargo test -p vn-core --features ts
```

The test **overwrites** every exported type here. After changing `vn-core`
models, rerun it and commit the updated files. `scripts/check.sh` also runs
`cargo check -p vn-core --features ts` so the feature itself cannot rot; it does
not detect generated-file drift, so do not treat a green check as proof that
the bindings are current.
