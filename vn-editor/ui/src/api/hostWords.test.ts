// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => [] as [string, Record<string, unknown>][]);
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (...call: [string, Record<string, unknown>]) => { calls.push(call); return { url: "vnprev://localhost/still/g/player.html?scene=a&v=1" }; }),
}));

import { setCurrentLocale } from "../i18n";
import { tauriApi } from "./real";

beforeEach(() => { calls.length = 0; setCurrentLocale("ru"); });
afterEach(() => setCurrentLocale("en"));

it("the system's file windows are named in the editor's language", async () => {
  for (const kind of ["image", "audio", "font", "files", "licence", "one_font", "one_licence"]) await tauriApi.pickImportFiles(kind);
  await tauriApi.styleSave("{}");
  await tauriApi.styleImport();
  expect(calls.map(([, { title, filter }]) => [title, filter])).toEqual([
    ["Выберите картинки", "Картинки"],
    ["Выберите звуки", "Звуки"],
    ["Выберите шрифты", "Шрифты"],
    ["Импорт файлов", "Картинки, звуки, шрифты"],
    ["Лицензия", "Текстовые файлы"],
    ["Файл шрифта", "Шрифты"],
    ["Лицензия", "Текстовые файлы"],
    ["Сохранить стиль", "Стиль VN-Maker"],
    ["Выберите файл стиля", "Стиль VN-Maker"],
  ]);
});

it("the game's window and the loading screen speak it too", async () => {
  await tauriApi.previewStart({ start_scene: "a" });
  expect(calls[0]).toEqual(["preview_start", {
    start_scene: "a",
    words: { lang: "ru", title: "Превью", ended: "Конец", stuck: "История остановилась: из этой сцены нет перехода дальше.", failed: "Превью не запустилось: {message}" },
  }]);
  expect((await tauriApi.previewStill({ scene: "a" })).url).toMatch(/&lang=ru$/);
});
