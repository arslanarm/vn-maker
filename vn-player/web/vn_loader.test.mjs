import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const loader = require("./vn_loader.js");

test("formatProgress shows percent and MB when the total is known", () => {
  assert.deepEqual(loader.formatProgress(512 * 1024, 1024 * 1024), {
    indeterminate: false,
    percent: 50,
    text: "50% \u00b7 0.5 MB / 1.0 MB",
  });
  assert.equal(loader.formatProgress(1024 * 1024, 1024 * 1024).text, "100% \u00b7 1.0 MB / 1.0 MB");
  assert.equal(loader.formatProgress(0, 1024 * 1024).percent, 0);
  assert.equal(loader.formatProgress(2 * 1024 * 1024, 1024 * 1024).percent, 100);
});

test("formatProgress is indeterminate without Content-Length", () => {
  assert.deepEqual(loader.formatProgress(256 * 1024, 0), {
    indeterminate: true,
    percent: null,
    text: "0.3 MB loaded",
  });
  assert.equal(loader.formatProgress(0, undefined).indeterminate, true);
  assert.equal(loader.formatProgress(-5, 0).text, "0.0 MB loaded");
});

test("phase labels name both downloads", () => {
  assert.equal(loader.phaseLabel("bundle"), "Downloading game data");
  assert.equal(loader.phaseLabel("wasm"), "Loading game engine");
  assert.equal(loader.phaseLabel("ready"), "Starting game");
});

test("compressed responses report an unknown total", () => {
  assert.equal(loader.contentLengthForProgress("1024", "gzip"), 0);
  assert.equal(loader.contentLengthForProgress("1024", "br, gzip"), 0);
  assert.equal(loader.contentLengthForProgress("1024", "identity"), 1024);
  assert.equal(loader.contentLengthForProgress("1024", ""), 1024);
  assert.equal(loader.contentLengthForProgress(null, null), 0);
});
