import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { reopenDemo } from "./reopen";

// A game that wears an earlier version of a built-in style (#82baaisc).

type Json = Record<string, any>;
type Store = { getState: () => { dirty: boolean; canUndo: boolean; snapshot: { theme: Json }; updateTheme: (theme: Json) => void; endHistoryGroup: () => void } };

const IDS = ["classic_night", "paper", "high_contrast", "warm_ink", "mono", "arcade_blue"];
/** The shipped versions before the present one: `""` the first, `".2"` the second. */
const VERSIONS = ["", ".2"];
const preset = (id: string, version = "") => readFileSync(fileURLToPath(new URL(`../../../presets/previous/${id}${version}.vnstyle.json`, import.meta.url)), "utf8");
const earlier = (id: string) => (JSON.parse(preset(id)) as { theme: Json }).theme;

const TEXT = {
  en: {
    open: "Open demo project",
    name: "Paper",
    custom: "Custom",
    active: "Active style: Paper",
    based: "Custom, based on “Paper”",
    edited: "Custom, based on “Paper”, with your changes",
    button: "Use the new version of the style",
    title: "Use the new version of “Paper”?",
    message: "Only the style's colours, borders, transparency and the space beside the words of the quick bar change. Your own look changes and the game's texts stay. Undo brings the old look back.",
    kept: "Your changes are kept: speaker name.",
    action: "Use the new version",
  },
  ru: {
    open: "Открыть демо-проект",
    name: "Бумага",
    custom: "Свой",
    active: "Активный стиль: Бумага",
    based: "Свой, на основе «Бумага»",
    edited: "Свой, на основе «Бумага», с вашими правками",
    button: "Взять новую версию стиля",
    title: "Взять новую версию стиля «Бумага»?",
    message: "Изменятся только цвета, рамки, прозрачность и поля у слов быстрой панели. Ваши правки вида и тексты игры останутся. Кнопка «Отменить» вернёт прежний вид.",
    kept: "Ваши правки не тронуты: имя говорящего.",
    action: "Взять новую версию",
  },
} as const;

const state = (page: Page) =>
  page.evaluate(() => {
    const { dirty, canUndo, snapshot } = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
    return { dirty, canUndo, theme: snapshot.theme };
  });

/** Lays `patch` over the game's look, as its artist did some versions ago. */
const wear = (page: Page, patch: Json) =>
  page.evaluate((patch) => {
    const over = (base: any, top: any): any =>
      top && typeof top === "object" && !Array.isArray(top)
        ? Object.fromEntries([...new Set([...Object.keys(base ?? {}), ...Object.keys(top)])].map((key) => [key, key in top ? over(base?.[key], top[key]) : base[key]]))
        : top;
    const store = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
    store.endHistoryGroup();
    store.updateTheme(over(store.snapshot.theme, patch));
    store.endHistoryGroup();
  }, patch);

/** The demo's music buttons have a border of their own for "not available". No
 * earlier version set one, so the new version leaves it: this game goes without. */
const withoutOwnBorder = (page: Page) =>
  page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
    const theme = structuredClone(store.snapshot.theme);
    delete theme.extras.jukebox.transport_style.disabled.border;
    store.updateTheme(theme);
    store.endHistoryGroup();
  });

/** Puts an earlier version on the way the editor's Apply does (vn-core). */
async function apply(page: Page, id: string, version: string) {
  const core = await import("../src/wasm/vn_core_wasm.js");
  core.initSync({ module: readFileSync(fileURLToPath(new URL("../src/wasm/vn_core_wasm_bg.wasm", import.meta.url))) });
  const { theme } = await state(page);
  const merged = JSON.parse(core.merge_style(preset(id, version), JSON.stringify(theme), [], null)) as { theme: Json };
  await page.evaluate((next) => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
    store.endHistoryGroup();
    store.updateTheme(next);
    store.endHistoryGroup();
  }, merged.theme);
}

async function openStyles(page: Page, lang: "en" | "ru") {
  await page.addInitScript((value) => localStorage.setItem("vn-editor-locale", value), lang);
  await page.goto("/");
  await page.getByRole("button", { name: TEXT[lang].open }).click();
  await toStyles(page, lang);
}

async function toStyles(page: Page, lang: "en" | "ru") {
  await page.getByRole("button", { name: lang === "ru" ? "Экраны" : "Screens", exact: true }).click();
  await page.getByRole("button", { name: lang === "ru" ? "Стили" : "Styles", exact: true }).click();
  await expect(page.getByTestId("style-presets").locator(".style-card")).toHaveCount(6);
}

for (const lang of ["en", "ru"] as const) {
  const text = TEXT[lang];
  test(`an earlier Paper is named and takes the new version in one Undo step (${lang})`, async ({ page }) => {
    await openStyles(page, lang);
    const label = page.getByTestId("style-active");
    const button = page.getByTestId("style-new-version");
    await expect(label).toHaveText(text.custom);
    await expect(button).toHaveCount(0);

    await withoutOwnBorder(page);
    await wear(page, earlier("paper"));
    await expect(label).toHaveText(text.based);
    await expect(button).toHaveText(text.button);
    const before = await state(page);

    // Without changes of the artist's the window has no list; "no" changes nothing.
    await button.click();
    const window = page.getByTestId("confirm-dialog");
    await expect(window).toContainText(text.title);
    await expect(window).toContainText(text.message);
    await expect(window).not.toContainText(text.kept.split(":")[0]);
    await page.getByTestId("confirm-cancel").click();
    expect((await state(page)).theme).toEqual(before.theme);

    await button.click();
    await expect(page.getByTestId("confirm-accept")).toHaveText(text.action);
    await page.getByTestId("confirm-accept").click();
    await expect(label).toHaveText(text.active);
    await expect(button).toHaveCount(0);
    const after = await state(page);
    expect(after.theme).not.toEqual(before.theme);
    expect(after.theme.strings).toEqual(before.theme.strings);
    expect(after.theme.screen).toMatchObject(before.theme.screen);

    await page.getByTestId("history-undo").click();
    await expect(label).toHaveText(text.based);
    expect((await state(page)).theme).toEqual(before.theme);
    await expect(button).toBeVisible();
  });

  test(`the artist's changes stay and are named (${lang})`, async ({ page }) => {
    await openStyles(page, lang);
    await wear(page, earlier("paper"));
    await wear(page, { dialogue: { name: { text: { color: "#7a2e8e" } } } });
    const label = page.getByTestId("style-active");
    await expect(label).toHaveText(text.edited);
    const before = await state(page);
    await page.getByTestId("style-new-version").click();
    await expect(page.getByTestId("confirm-dialog")).toContainText(text.kept);
    await page.getByTestId("confirm-accept").click();
    await expect(page.getByTestId("style-new-version")).toHaveCount(0);
    await expect(label).toHaveText(text.edited);
    const after = (await state(page)).theme;
    expect(after.dialogue.name.text.color).toBe("#7a2e8e");
    expect(after.menus.hint.color).not.toBe(before.theme.menus.hint.color);
    await page.getByTestId("history-undo").click();
    expect((await state(page)).theme).toEqual(before.theme);
  });
}

for (const version of VERSIONS) {
  test(`every built-in style: the ${version ? "second" : "first"} version becomes the new one, and back`, async ({ page }) => {
    await openStyles(page, "en");
    await withoutOwnBorder(page);
    const label = page.getByTestId("style-active");
    for (const id of IDS) {
      await apply(page, id, version);
      await expect(label).toHaveAttribute("data-style-origin", id);
      const before = await state(page);
      await page.getByTestId("style-new-version").click();
      await page.getByTestId("confirm-accept").click();
      // The demo's music player has boxed buttons, which the first High Contrast
      // isn't drawn for: they keep the earlier colours, the rest is new.
      if (id === "high_contrast" && !version) await expect(label).toHaveText("Custom, based on “High Contrast”");
      else await expect(label).toHaveAttribute("data-style-id", id);
      await expect(page.getByTestId("style-new-version")).toHaveCount(0);
      await page.getByTestId("history-undo").click();
      await expect(label).toHaveAttribute("data-style-origin", id);
      expect((await state(page)).theme).toEqual(before.theme);
    }
  });
}

test("a border the game had before the style set one stays the game's", async ({ page }) => {
  await openStyles(page, "en");
  const border = async () => (await state(page)).theme.extras.jukebox.transport_style.disabled.border;
  const own = await border();
  expect(own.color).toBe("#5a3a44");
  await apply(page, "paper", ".2");
  await page.getByTestId("style-new-version").click();
  await page.getByTestId("confirm-accept").click();
  await expect(page.getByTestId("style-new-version")).toHaveCount(0);
  await expect(page.getByTestId("style-active")).toHaveText(TEXT.en.based);
  expect(await border()).toEqual(own);
  expect((await state(page)).theme.menus.line_color).toBe("#c8b89a");
});

test("saving and opening leave the earlier look as it is", async ({ page }) => {
  await openStyles(page, "en");
  await wear(page, earlier("paper"));
  const worn = (await state(page)).theme;
  await expect(page.getByTestId("style-new-version")).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(async () => (await state(page)).dirty).toBe(false);
  expect((await state(page)).theme).toEqual(worn);
  await reopenDemo(page);
  expect((await state(page)).theme).toEqual(worn);
  await toStyles(page, "en");
  await expect(page.getByTestId("style-active")).toHaveText(TEXT.en.based);
  await expect(page.getByTestId("style-new-version")).toBeVisible();
  const opened = await state(page);
  expect(opened.dirty).toBe(false);
  expect(opened.theme).toEqual(worn);
});
