import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
  assert.equal(loader.phaseLabel("bundle"), "Downloading the game");
  assert.equal(loader.phaseLabel("wasm"), "Preparing the game");
  assert.equal(loader.phaseLabel("ready"), "Starting the game");
});

test("the editor's previews load in its language", () => {
  assert.equal(loader.phaseLabel("wasm", "ru"), "Подготовка игры");
  assert.equal(loader.formatProgress(256 * 1024, 0, "ru").text, "загружено 0,3 МБ");
  assert.equal(loader.formatProgress(512 * 1024, 1024 * 1024, "ru").text, "50% \u00b7 0,5 МБ / 1,0 МБ");
  assert.equal(loader.words(null).reload, "Reload");
  assert.equal(loader.phaseLabel("wasm", "constructor"), "Preparing the game");
  assert.deepEqual(Object.keys(loader.words("ru")), Object.keys(loader.words("en")));
});

test("compressed responses report an unknown total", () => {
  assert.equal(loader.contentLengthForProgress("1024", "gzip"), 0);
  assert.equal(loader.contentLengthForProgress("1024", "br, gzip"), 0);
  assert.equal(loader.contentLengthForProgress("1024", "identity"), 1024);
  assert.equal(loader.contentLengthForProgress("1024", ""), 1024);
  assert.equal(loader.contentLengthForProgress(null, null), 0);
});

test("the address names the language, else the page does", () => {
  assert.equal(loader.pageLanguage(null, "ru"), "ru");
  assert.equal(loader.pageLanguage(null, "en"), "en");
  assert.equal(loader.pageLanguage("en", "ru"), "en");
  assert.equal(loader.pageLanguage("ru", "en"), "ru");
  assert.equal(loader.pageLanguage(null, ""), "en");
});

test("every phase and the button are in Russian", () => {
  assert.deepEqual(
    ["bundle", "wasm", "ready", ""].map((phase) => loader.phaseLabel(phase, "ru")),
    ["Загрузка игры", "Подготовка игры", "Запуск игры", "Загрузка"],
  );
  assert.equal(loader.words("ru").reload, "Обновить страницу");
});

test("a failed download says what to do and keeps the server's code", () => {
  assert.equal(
    loader.errorLine("Could not load game.vnb: HTTP 404 Not Found", true, "ru"),
    "Не удалось загрузить игру. Проверьте интернет и нажмите «Обновить страницу». (HTTP 404)",
  );
  assert.equal(
    loader.errorLine("Failed to fetch", true, "en"),
    "Couldn't load the game. Check your connection and press Reload.",
  );
  // The advice names the button that is there.
  for (const lang of ["en", "ru"]) assert.ok(loader.words(lang).download.includes(loader.words(lang).reload));
});

test("everything the player says when it can't start has a translation", () => {
  const source = readFileSync(new URL("../src/player_text.rs", import.meta.url), "utf8");
  const said = [...source.matchAll(/pub const \w+: &str =\s*"([^"]+)";/g)].map((match) => match[1]);
  assert.equal(said.length, 4);
  assert.deepEqual([...loader.startErrors].sort(), [...said].sort());
  for (const text of said) {
    assert.equal(loader.errorLine(text, false, "en"), text);
    assert.match(loader.errorLine(text, false, "ru"), /^Игра не запускается: .*Автору: /);
  }
});

test("any other error is told after the plain words", () => {
  assert.equal(loader.errorLine("memory access out of bounds", false, "ru"), "Не удалось загрузить игру. memory access out of bounds");
  assert.equal(loader.errorLine("constructor", false, "en"), "Couldn't load the game. constructor");
});
