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

  // The editor's previews say which language it is in (`?lang=`). A game loads
  // in English: its page knows no language.
  var WORDS = {
    en: {
      loading: "Loading",
      bundle: "Downloading game data",
      wasm: "Loading game engine",
      ready: "Starting game",
      failed: "Could not load the game.",
      reload: "Reload",
      megabytes: function (value) {
        return value + " MB";
      },
      loaded: function (amount) {
        return amount + " loaded";
      },
    },
    ru: {
      loading: "Загрузка",
      bundle: "Загрузка данных игры",
      wasm: "Загрузка движка игры",
      ready: "Запуск игры",
      failed: "Не удалось загрузить игру.",
      reload: "Загрузить снова",
      megabytes: function (value) {
        return value.replace(".", ",") + " МБ";
      },
      loaded: function (amount) {
        return "загружено " + amount;
      },
    },
  };

  function words(lang) {
    return lang === "ru" ? WORDS.ru : WORDS.en;
  }

  function formatMegabytes(bytes, lang) {
    var value = Number(bytes) || 0;
    if (value < 0) value = 0;
    return words(lang).megabytes((value / 1048576).toFixed(1));
  }

  // Returns { indeterminate, percent, text }. `percent` is null and `text`
  // shows only the loaded amount when Content-Length is missing or zero.
  function formatProgress(loaded, total, lang) {
    var have = Number(loaded) || 0;
    var all = Number(total) || 0;
    if (have < 0) have = 0;
    if (all > 0) {
      var percent = Math.floor(Math.min(1, have / all) * 100);
      if (percent < 0) percent = 0;
      return {
        indeterminate: false,
        percent: percent,
        text: percent + "% \u00b7 " + formatMegabytes(have, lang) + " / " + formatMegabytes(all, lang),
      };
    }
    return {
      indeterminate: true,
      percent: null,
      text: words(lang).loaded(formatMegabytes(have, lang)),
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

  function phaseLabel(phase, lang) {
    var said = words(lang);
    if (phase === "bundle" || phase === "wasm" || phase === "ready") return said[phase];
    return said.loading;
  }

  return {
    words: words,
    formatMegabytes: formatMegabytes,
    formatProgress: formatProgress,
    contentLengthForProgress: contentLengthForProgress,
    phaseLabel: phaseLabel,
  };
});
