// Pure formatting helpers for the web loading overlay (index.html).
// Loaded as a plain script in exported games and as CommonJS in the Node unit
// test (vn_loader.test.mjs).
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.VnLoader = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function formatMegabytes(bytes) {
    var value = Number(bytes) || 0;
    if (value < 0) value = 0;
    return (value / 1048576).toFixed(1) + " MB";
  }

  // Returns { indeterminate, percent, text }. `percent` is null and `text`
  // shows only the loaded amount when Content-Length is missing or zero.
  function formatProgress(loaded, total) {
    var have = Number(loaded) || 0;
    var all = Number(total) || 0;
    if (have < 0) have = 0;
    if (all > 0) {
      var percent = Math.floor(Math.min(1, have / all) * 100);
      if (percent < 0) percent = 0;
      return {
        indeterminate: false,
        percent: percent,
        text: percent + "% \u00b7 " + formatMegabytes(have) + " / " + formatMegabytes(all),
      };
    }
    return {
      indeterminate: true,
      percent: null,
      text: formatMegabytes(have) + " loaded",
    };
  }

  // Content-Length counts compressed bytes when Content-Encoding is set, so
  // progress against it would be meaningless; treat the total as unknown.
  function contentLengthForProgress(contentLength, contentEncoding) {
    var encoding = String(contentEncoding || "").trim().toLowerCase();
    if (encoding && encoding !== "identity") return 0;
    var value = Number(contentLength) || 0;
    return value > 0 ? value : 0;
  }

  function phaseLabel(phase) {
    if (phase === "bundle") return "Downloading game data";
    if (phase === "wasm") return "Loading game engine";
    if (phase === "ready") return "Starting game";
    return "Loading";
  }

  return {
    formatMegabytes: formatMegabytes,
    formatProgress: formatProgress,
    contentLengthForProgress: contentLengthForProgress,
    phaseLabel: phaseLabel,
  };
});
