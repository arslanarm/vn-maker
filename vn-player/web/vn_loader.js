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

  // What the player reads until the game starts. The language is the page's
  // `lang`, which the export sets to the story's; the editor's previews name
  // theirs (`?lang=`).
  //
  // `start`: what the player (Rust) says when the game can't start, by its
  // English text in vn-player/src/player_text.rs (vn_loader.test.mjs compares).
  var WORDS = {
    en: {
      loading: "Loading",
      bundle: "Downloading the game",
      wasm: "Preparing the game",
      ready: "Starting the game",
      failed: "Couldn't load the game.",
      download: "Couldn't load the game. Check your connection and press Reload.",
      reload: "Reload",
      start: {},
      megabytes: function (value) {
        return value + " MB";
      },
      loaded: function (amount) {
        return amount + " loaded";
      },
    },
    ru: {
      loading: "Загрузка",
      bundle: "Загрузка игры",
      wasm: "Подготовка игры",
      ready: "Запуск игры",
      failed: "Не удалось загрузить игру.",
      download: "Не удалось загрузить игру. Проверьте интернет и нажмите «Обновить страницу».",
      reload: "Обновить страницу",
      start: {
        "This game can’t start because its files are damaged or incomplete. Export it again from VN-Maker.":
          "Игра не запускается: её файлы повреждены или скачались не полностью. Автору: экспортируйте игру из VN-Maker ещё раз.",
        "This game can’t start because its files couldn’t be read. Export it again from VN-Maker.":
          "Игра не запускается: не удалось прочитать её файлы. Автору: экспортируйте игру из VN-Maker ещё раз.",
        "This game can’t start because its fonts couldn’t be loaded. Export it again from VN-Maker.":
          "Игра не запускается: не удалось загрузить шрифты. Автору: экспортируйте игру из VN-Maker ещё раз.",
        "This game can’t start because its start scene is missing. Export it again from VN-Maker after checking the start scene.":
          "Игра не запускается: нет начальной сцены. Автору: проверьте её в VN-Maker и экспортируйте игру ещё раз.",
      },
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

  // `asked`: the `?lang=` of the address, null without one.
  function pageLanguage(asked, page) {
    return (asked === null || asked === undefined ? page : asked) === "ru" ? "ru" : "en";
  }

  // The line the player reads for an error. `download`: a file did not arrive,
  // so trying again can help; the server's code is kept for a report.
  function errorLine(message, download, lang) {
    var said = words(lang);
    var text = String(message);
    if (download) {
      var code = /\bHTTP \d{3}\b/.exec(text);
      return said.download + (code ? " (" + code[0] + ")" : "");
    }
    if (Object.prototype.hasOwnProperty.call(WORDS.ru.start, text)) return said.start[text] || text;
    return said.failed + " " + text;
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
    pageLanguage: pageLanguage,
    errorLine: errorLine,
    startErrors: Object.keys(WORDS.ru.start),
    formatMegabytes: formatMegabytes,
    formatProgress: formatProgress,
    contentLengthForProgress: contentLengthForProgress,
    phaseLabel: phaseLabel,
  };
});
