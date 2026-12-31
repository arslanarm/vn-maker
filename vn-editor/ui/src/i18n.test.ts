// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { detectLocale, en, firstStartLocale, getLocale, ru, setCurrentLocale, t, tp } from "./i18n";
import { issueText } from "./problems/translate";
import issues from "./problems/__fixtures__/issues.json";

afterEach(() => {
  setCurrentLocale("en");
  localStorage.clear();
});

describe("i18n", () => {
  it("detects Russian from the system locale", () => {
    expect(detectLocale("ru-RU")).toBe("ru");
    expect(detectLocale("ru")).toBe("ru");
    expect(detectLocale("en-US")).toBe("en");
    expect(detectLocale("de-DE")).toBe("en");
  });

  it("does not speak of the editor in the first person", () => {
    const own = (Object.keys(ru) as (keyof typeof ru)[]).filter((key) => /^[а-яё]+(аю|яю|ирую)([ …]|$)/i.test(ru[key]));
    expect(own.map((key) => ru[key])).toEqual([]);
  });

  it("writes yes and no in lowercase everywhere: they are values inside a phrase", () => {
    const keys = (Object.keys(en) as (keyof typeof en)[]).filter((key) => /\.(yes|no)$/.test(key));
    expect(keys).toEqual(expect.arrayContaining(["project.yes", "project.no", "condition.yes", "condition.no", "hotspots.clickNote.yes", "hotspots.clickNote.no"]));
    for (const key of keys) {
      const yes = key.endsWith(".yes");
      expect([key, en[key], ru[key]]).toEqual([key, yes ? "yes" : "no", yes ? "да" : "нет"]);
    }
  });

  it("calls a character's expression «эмоция» everywhere in Russian", () => {
    const other = (text: string) => /выражени/i.test(text);
    expect(Object.entries(ru).filter(([, text]) => other(text))).toEqual([]);
    expect(other(readFileSync(join(__dirname, "theme/settingsCatalog.ts"), "utf8"))).toBe(false);
  });

  it("confirmations read right for 1, 2 and 5 things (#as4h2wbq)", () => {
    const say = (count: number) => [tp("project.changeTypeConfirm", count), tp("scene.referenceCount", count), tp("screens.deleteAchievementRefs", count)];
    expect(say(1)).toEqual(["This affects 1 reference.", "1 reference", "1 track is unlocked by this achievement. After deleting it, the track will be available from the start."]);
    for (const n of [2, 5]) {
      expect(say(n)).toEqual([`This affects ${n} references.`, `${n} references`, `${n} tracks are unlocked by this achievement. After deleting it, the tracks will be available from the start.`]);
    }
    setCurrentLocale("ru");
    expect(say(1)).toEqual(["Это затронет 1 ссылку.", "1 ссылка", "Этим достижением открывается 1 трек. После удаления он будет доступен сразу."]);
    expect(say(2)).toEqual(["Это затронет 2 ссылки.", "2 ссылки", "Этим достижением открываются 2 трека. После удаления они будут доступны сразу."]);
    expect(say(5)).toEqual(["Это затронет 5 ссылок.", "5 ссылок", "Этим достижением открывается 5 треков. После удаления они будут доступны сразу."]);
  });
  it("uses Russian plural forms", () => {
    setCurrentLocale("ru");
    expect(tp("problems.count", 1)).toBe("1 проблема");
    expect(tp("problems.count", 2)).toBe("2 проблемы");
    expect(tp("problems.count", 5)).toBe("5 проблем");
    expect(tp("scene.optionCount", 21)).toBe("21 ответ");
    // The import result (#ns9fqdp9).
    expect([1, 2, 5].map((count) => tp("assets.fileCount", count))).toEqual(["1 файл", "2 файла", "5 файлов"]);
    expect([1, 2, 5].map((count) => tp("assets.licenceCount", count))).toEqual(["1 лицензия", "2 лицензии", "5 лицензий"]);
    expect(tp("assets.addedFiles", 1)).toBe("Добавлен 1 файл");
    expect(tp("assets.addedFiles", 3)).toBe("Добавлено 3 файла");
    expect(tp("assets.addedFiles", 5)).toBe("Добавлено 5 файлов");
  });

  it("says how many places use a file or a character, in both languages", () => {
    const places = (key: "assets.usedInPlaces" | "characters.usedInPlaces", locale: "en" | "ru") =>
      [1, 2, 5, 11, 21, 22].map((n) => tp(key, n, undefined, locale));
    expect(places("assets.usedInPlaces", "ru")).toEqual([
      "Файл используется в 1 месте.",
      "Файл используется в 2 местах.",
      "Файл используется в 5 местах.",
      "Файл используется в 11 местах.",
      "Файл используется в 21 месте.",
      "Файл используется в 22 местах.",
    ]);
    expect(places("characters.usedInPlaces", "ru")[0]).toBe("Персонаж используется в 1 месте.");
    expect(places("characters.usedInPlaces", "ru")[2]).toBe("Персонаж используется в 5 местах.");
    expect(places("assets.usedInPlaces", "en").slice(0, 2)).toEqual(["This file is used in 1 place.", "This file is used in 2 places."]);
    expect(places("characters.usedInPlaces", "en").slice(0, 2)).toEqual(["This character is used in 1 place.", "This character is used in 2 places."]);
  });

  it("keeps English plurals in English", () => {
    expect(tp("problems.count", 1)).toBe("1 problem");
    expect(tp("problems.count", 3)).toBe("3 problems");
  });

  it("persists the selected locale and sets the document language", () => {
    setCurrentLocale("ru");
    expect(localStorage.getItem("vn-editor-locale")).toBe("ru");
    expect(document.documentElement.lang).toBe("ru");
    expect(getLocale()).toBe("ru");
    setCurrentLocale("en");
    expect(localStorage.getItem("vn-editor-locale")).toBe("en");
    expect(document.documentElement.lang).toBe("en");
  });

  it("interpolates parameters", () => {
    setCurrentLocale("ru");
    expect(t("project.addedVariable", { id: "score" })).toBe(
      "Добавлена переменная score.",
    );
  });

  it("uses the agreed Russian wording for Extras, manual pages, optional styles and nav arrows", () => {
    setCurrentLocale("ru");
    expect(t("preview.screen.extras")).toBe("Дополнительно");
    expect(t("screens.extrasOrder")).toContain("Дополнительно");
    expect(t("screens.extrasHint")).toContain("Дополнительно");
    expect(t("screens.emptyExtras")).toContain("Дополнительно");
    for (const key of ["screens.extrasOrder", "screens.extrasHint", "screens.emptyExtras"] as const) {
      expect(t(key)).not.toContain("Экстра");
    }
    expect(t("design.save.manualPages")).toBe("Количество ручных страниц (1..10)");
    expect(t("design.customize", { name: "Наведение" })).toBe("Настроить стиль „Наведение“");
    expect(t("design.resetState", { name: "Недоступно" })).toBe("Сбросить стиль „Недоступно“");
    expect(t("design.implicitDisabled")).toBe("Затемнённое обычное (состояние „Недоступно“ не задано)");
    expect(t("design.canonicalize")).toBe("Убрать неявное состояние „Недоступно“");
    expect(t("hotspots.nav_left")).toBe("Влево");
    expect(t("hotspots.nav_right")).toBe("Вправо");
    expect(t("hotspots.nav_up")).toBe("Вверх");
    expect(t("hotspots.nav_down")).toBe("Вниз");

    setCurrentLocale("en");
    expect(t("design.customize", { name: "Hover" })).toBe("Customize style “Hover”");
    expect(t("design.resetState", { name: "Disabled" })).toBe("Reset style “Disabled”");
  });

  it("has en and ru templates for every screens_invalid reason in the fixture", () => {
    const reasons = new Set(
      (issues as unknown as { kind: string; params?: Record<string, string> }[])
        .filter((issue) => issue.kind === "screens_invalid")
        .map((issue) => issue.params?.reason ?? ""),
    );
    expect(reasons.size).toBeGreaterThan(0);
    for (const reason of reasons) {
      const key = `issue.screens_invalid.${reason}`;
      expect(en, key).toHaveProperty(key);
      expect(ru, key).toHaveProperty(key);
    }
  });

  it("has en and ru templates for every rich_text reason in the fixture", () => {
    const rows = issues as unknown as { kind: string; params?: Record<string, string> }[];
    for (const [kind, prefix] of [
      ["rich_text_syntax", "issue.rich_text_syntax"],
      ["rich_text_bad_value", "issue.rich_text_bad_value"],
    ] as const) {
      const reasons = new Set(rows.filter((issue) => issue.kind === kind).map((issue) => issue.params?.reason ?? "")
        .filter((reason) => reason.length > 0));
      expect(reasons.size, kind).toBeGreaterThan(0);
      for (const reason of reasons) {
        expect(en, `${prefix}.${reason}`).toHaveProperty(`${prefix}.${reason}`);
        expect(ru, `${prefix}.${reason}`).toHaveProperty(`${prefix}.${reason}`);
      }
    }
  });

  it("has en and ru templates for every transition/hotspot reason in the fixture", () => {
    const rows = issues as unknown as { kind: string; params?: Record<string, string> }[];
    for (const [kind, prefix] of [
      ["transition_invalid", "issue.transition_invalid"],
      ["hotspot_invalid", "issue.hotspot_invalid"],
      ["font_fallback", "issue.font_fallback"],
    ] as const) {
      const reasons = new Set(rows.filter((issue) => issue.kind === kind).map((issue) => issue.params?.reason ?? "")
        .filter((reason) => reason.length > 0));
      expect(reasons.size, kind).toBeGreaterThan(0);
      for (const reason of reasons) {
        expect(en, `${prefix}.${reason}`).toHaveProperty(`${prefix}.${reason}`);
        expect(ru, `${prefix}.${reason}`).toHaveProperty(`${prefix}.${reason}`);
      }
    }
  });

  it("localizes faux font styles in issue messages and has en/ru style keys", () => {
    for (const style of ["bold", "italic", "bold_italic"]) {
      expect(en, style).toHaveProperty(`issue.font_style.${style}`);
      expect(ru, style).toHaveProperty(`issue.font_style.${style}`);
    }
    setCurrentLocale("ru");
    const faux = (issues as unknown as { kind: string; params?: Record<string, string> }[]).find(
      (issue) => issue.kind === "font_fallback" && issue.params?.reason === "faux",
    );
    expect(faux).toBeTruthy();
    const text = issueText(faux as never);
    expect(text).toContain("полужирный");
    expect(text).toContain("будет сымитировано");
    expect(text).not.toContain("bold");
  });
});

describe("the editor's language on a first start (QA D5)", () => {
  it("follows the system's language until a language was chosen", () => {
    expect(firstStartLocale(false, "ru_RU.UTF-8")).toBe("ru");
    expect(firstStartLocale(false, "en_GB.UTF-8")).toBe("en");
    expect(firstStartLocale(false, "de_DE")).toBe("en");
    expect(firstStartLocale(true, "ru_RU.UTF-8")).toBeNull();
    expect(firstStartLocale(false, null)).toBeNull();
    expect(firstStartLocale(false, "")).toBeNull();
  });
});
