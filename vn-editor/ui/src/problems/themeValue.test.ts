import { afterEach, describe, expect, it } from "vitest";
import type { Issue } from "../gen/Issue";
import { setCurrentLocale } from "../i18n";
import { issueText, themeValueText } from "./translate";

function issue(params: Record<string, string>, message = "core fallback message"): Issue {
  return {
    severity: "error",
    kind: "theme_value",
    scene: null,
    step: null,
    field: params.field ?? "theme",
    message,
    params,
    target: { kind: "theme_field", path: params.field ?? "theme" },
  };
}

const cases: { reason: string; params: Record<string, string>; en: string[]; ru: string[] }[] = [
  { reason: "range", params: { field: "screen.base_width", value: "100", min: "640", max: "3840" }, en: ["between 640 and 3840", "100"], ru: ["от 640 до 3840", "100"] },
  { reason: "color", params: { field: "dialogue.box.color", value: "red", allowed: "#rgb or #rrggbb" }, en: ["not a colour", "red"], ru: ["не является цветом", "red"] },
  { reason: "aspect", params: { field: "screen.base_width", value: "100×720", allowed: "16:9, 4:3" }, en: ["16:9 nor 4:3", "100×720"], ru: ["не 16:9 и не 4:3", "100×720"] },
  { reason: "too_long", params: { field: "strings.menu.load", value: "xxxx", max: "200", length: "201" }, en: ["201 characters", "200"], ru: ["201 символов", "200"] },
  { reason: "control_chars", params: { field: "strings.menu.load", value: "a\nb" }, en: ["control characters"], ru: ["управляющие символы"] },
  { reason: "empty", params: { field: "options.tabs.items[0].id", value: "" }, en: ["must not be empty"], ru: ["не может быть пустым"] },
  { reason: "duplicate", params: { field: "options.tabs.items[0].id", value: "display" }, en: ["used more than once", "display"], ru: ["несколько раз", "display"] },
  { reason: "extension", params: { field: "fonts.ui.path", value: "x.png", allowed: ".ttf, .otf" }, en: ["wrong file type", "x.png"], ru: ["неподходящий тип файла", "x.png"] },
  { reason: "count", params: { field: "fonts.player_choices", value: "4", max: "3" }, en: ["4 entries", "3"], ru: ["4", "3"] },
  { reason: "min", params: { field: "menus.slider.knob_size", value: "4", min: "8" }, en: ["at least 8", "4"], ru: ["не меньше 8", "4"] },
  { reason: "enum", params: { field: "theme", value: "left", allowed: "horizontal, vertical" }, en: ["unknown value", "left", "horizontal, vertical"], ru: ["неизвестное значение", "left"] },
  { reason: "not_allowed", params: { field: "transitions.scene.wait", value: "true", allowed: "false" }, en: ["not allowed here", "true"], ru: ["недопустимо", "true"] },
  { reason: "max_slots", params: { field: "save_slots.pages.manual_pages", value: "70", max: "16" }, en: ["70", "16"], ru: ["70", "16"] },
  { reason: "storage", params: { field: "save_slots.thumbnail", value: "8.1", max: "4" }, en: ["8.1 MB", "4 MB"], ru: ["8.1 МБ", "4 МБ"] },
  { reason: "unused_tab", params: { field: "options.tabs.items", value: "unused" }, en: ["no settings", "unused"], ru: ["нет настроек", "unused"] },
  { reason: "omitted", params: { field: "options.groups", value: "skip.unread" }, en: ["omits built-in", "skip.unread"], ru: ["пропущена встроенная", "skip.unread"] },
  { reason: "placeholder", params: { field: "strings.toasts.achievement", value: "ok", placeholder: "{title}" }, en: ["placeholder {title}"], ru: ["подстановку {title}"] },
  { reason: "parse", params: { field: "theme", value: "", detail: "expected value at line 1 column 2" }, en: ["could not be parsed", "expected value at line 1"], ru: ["не удалось разобрать", "expected value at line 1"] },
];

afterEach(() => setCurrentLocale("en"));

describe("theme_value reason templates", () => {
  for (const item of cases) {
    it(`${item.reason} has en and ru text without empty quotes`, () => {
      const value = issue({ reason: item.reason, ...item.params });
      setCurrentLocale("en");
      const en = issueText(value);
      for (const part of item.en) expect(en).toContain(part);
      expect(en).not.toContain("«»");
      expect(en).not.toContain('""');
      setCurrentLocale("ru");
      const ru = issueText(value);
      for (const part of item.ru) expect(ru).toContain(part);
      expect(ru).not.toContain("«»");
    });
  }

  it("falls back to the core message when a needed param or the reason is missing", () => {
    for (const locale of ["en", "ru"] as const) {
      setCurrentLocale(locale);
      const missing = issue({ reason: "range", field: "screen.base_width", value: "100", max: "3840" }, "core range message");
      expect(themeValueText(missing)).toBeNull();
      expect(issueText(missing)).toBe("core range message");
      const unknown = issue({ reason: "brand_new_reason", field: "x", value: "y" }, "core unknown message");
      expect(issueText(unknown)).toBe("core unknown message");
      const legacy = issue({ field: "dialogue.box.color", value: "red" }, "legacy core message");
      expect(issueText(legacy)).toBe("legacy core message");
    }
  });
});
