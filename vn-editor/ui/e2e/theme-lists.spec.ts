import { expect, test, type Page } from "@playwright/test";
import { openAllSettingsFor, themeAt } from "./design";

// #64yhfa38: one list pattern in All settings and the Design inspector for the
// theme lists the old forms had (settings-screen group items, player font
// choices, the caption style and frame, insert styles) and the save storage
// estimate.

const TEXT = {
  en: {
    open: "Open demo project",
    screens: "Screens",
    remove: (label: string) => `Remove: ${label}`,
    down: (label: string) => `Move down: ${label}`,
    skipUnread: "Skip unread lines",
    removedFromGroup: "“Skip unread lines” removed from the group.",
    undo: "Undo",
    omitted: "The menu has no “Skip unread lines” setting. Add it to one of the groups.",
    addItem: "+ Add item",
    estimate60: "Manual slots: 60 (limit 60) · about 2.9 MB in the browser",
    overStorage: /Over 4 MB/,
    counter: (n: number) => `${n} of 3`,
    noMore: "No more than 3 choices",
    licence: /licen[cs]e/i,
    choiceFont: "Font file",
    addCaption: "+ Default caption style",
    noFrame: "No frame",
    addFrame: "Add frame",
    keepDefault: "The default style is always needed",
    style1: "Style 2",
  },
  ru: {
    open: "Открыть демо-проект",
    screens: "Экраны",
    remove: (label: string) => `Удалить: ${label}`,
    down: (label: string) => `Ниже: ${label}`,
    skipUnread: "Пропускать непрочитанное",
    removedFromGroup: "«Пропускать непрочитанное» убран из группы.",
    undo: "Отменить",
    omitted: "В меню нет настройки «Пропускать непрочитанное». Добавьте её в одну из групп.",
    addItem: "+ Добавить пункт",
    estimate60: "Ручных слотов: 60 (предел 60) · примерно 2,9 МБ в браузере",
    overStorage: /Больше 4 МБ/,
    counter: (n: number) => `${n} из 3`,
    noMore: "Не больше 3 вариантов",
    licence: /лицензи/i,
    choiceFont: "Файл шрифта",
    addCaption: "+ Стиль субтитра по умолчанию",
    noFrame: "Без рамки",
    addFrame: "Добавить рамку",
    keepDefault: "Обычный стиль нужен всегда",
    style1: "Стиль 2",
  },
} as const;

async function openScreens(page: Page, locale: "en" | "ru") {
  await page.addInitScript((l) => localStorage.setItem("vn-editor-locale", l), locale);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: TEXT[locale].open }).click();
  await expect(page.getByTestId("moment-strip")).toBeVisible();
  await page.locator(".rail").getByRole("button", { name: TEXT[locale].screens, exact: true }).click();
  await expect(page.getByTestId("v2-design-panel")).toBeVisible();
}

const groupItems = (page: Page) =>
  page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().snapshot.theme.options.groups[0].items as string[]);

function updateTheme(page: Page, patch: (theme: any) => any) {
  return page.evaluate(async (source) => {
    const store = (window as any).__VN_EDITOR_STORE__.getState();
    // eslint-disable-next-line no-new-func
    const next = new Function("theme", `return (${source})(theme)`)(structuredClone(store.snapshot.theme));
    store.updateTheme(next);
    await store.validateNow();
  }, patch.toString());
}

for (const locale of ["en", "ru"] as const) {
  const text = TEXT[locale];

  test(`settings screen group: remove, undo, reorder and add items; the omitted-setting warning shows (${locale})`, async ({ page }) => {
    await openScreens(page, locale);
    const all = await openAllSettingsFor(page, "options.group.display");
    const block = all.getByTestId("list-options-items");
    await expect(block.locator("[data-list-row]")).toHaveCount(3);
    // The single <select> row is gone: the list replaces it.
    await expect(all.getByTestId("all-setting-options.groups[].items")).toHaveCount(0);

    await block.getByRole("button", { name: text.remove(text.skipUnread) }).click();
    await expect.poll(() => groupItems(page)).toEqual(["display.fullscreen", "skip.after_choices"]);
    await expect(block.locator(".theme-issue").filter({ hasText: text.omitted })).toBeVisible();
    // Focus stays in the list for the next key.
    await expect(block.locator("[data-list-row]").nth(1)).toBeFocused();
    await expect(block.getByTestId("list-options-items-note")).toHaveText(`${text.removedFromGroup} ${text.undo}`);
    await block.getByTestId("list-options-items-note").getByRole("button", { name: text.undo }).click();
    await expect.poll(() => groupItems(page)).toEqual(["display.fullscreen", "skip.unread", "skip.after_choices"]);
    await expect(block.getByTestId("list-options-items-note")).toHaveCount(0);

    // Keyboard: Alt+↓ moves the focused row, Delete on the row removes it.
    const first = block.locator('[data-list-row="display.fullscreen"]');
    await first.focus();
    await page.keyboard.press("Alt+ArrowDown");
    await expect.poll(() => groupItems(page)).toEqual(["skip.unread", "display.fullscreen", "skip.after_choices"]);
    await expect(block.locator('[data-list-row="display.fullscreen"]')).toBeFocused();
    await block.getByRole("button", { name: text.down(text.skipUnread) }).click();
    await expect.poll(() => groupItems(page)).toEqual(["display.fullscreen", "skip.unread", "skip.after_choices"]);
    await block.locator('[data-list-row="skip.unread"]').focus();
    await page.keyboard.press("Delete");
    await expect.poll(() => groupItems(page)).toEqual(["display.fullscreen", "skip.after_choices"]);

    // Add it back from the picker, which names settings in words.
    const add = block.getByTestId("list-options-add");
    await expect(add.locator("option").first()).toHaveText(text.addItem);
    await expect(add.locator("option", { hasText: "skip.unread" })).toHaveCount(0);
    await add.selectOption({ label: text.skipUnread });
    await expect.poll(() => groupItems(page)).toEqual(["display.fullscreen", "skip.after_choices", "skip.unread"]);
    await expect(block.locator(".theme-issue").filter({ hasText: text.omitted })).toHaveCount(0);
  });

  test(`a key right after Undo moves the undone list, never the one drawn before Undo (${locale})`, async ({ page }) => {
    await openScreens(page, locale);
    const all = await openAllSettingsFor(page, "options.group.display");
    const block = all.getByTestId("list-options-items");
    await block.getByRole("button", { name: text.remove(text.skipUnread) }).click();
    await expect.poll(() => groupItems(page)).toEqual(["display.fullscreen", "skip.after_choices"]);
    // Undo and Alt+↓ in one task, before the panel draws the undone theme:
    // what CI hit now and then under load.
    await page.evaluate(() => {
      (window as any).__VN_EDITOR_STORE__.getState().undo();
      const row = document.querySelector<HTMLElement>('[data-testid="list-options-items"] [data-list-row="display.fullscreen"]')!;
      row.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", altKey: true, bubbles: true, cancelable: true }));
    });
    await expect.poll(() => groupItems(page)).toEqual(["skip.unread", "display.fullscreen", "skip.after_choices"]);
  });

  test(`a setting picked on the settings screen shows its group's items, itself marked (${locale})`, async ({ page }) => {
    await openScreens(page, locale);
    await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().setVisualSelectedId("options.widget.skip.unread"));
    const inspector = page.getByTestId("v2-inspector");
    await expect(inspector).toHaveAttribute("data-owner", "options.widget.skip.unread");
    const block = inspector.getByTestId("list-options-items");
    await expect(block.locator('[data-list-row="skip.unread"]')).toHaveAttribute("aria-current", "true");
    await expect(inspector).not.toContainText(locale === "ru" ? "нет основных настроек" : "no main settings");
    await block.getByRole("button", { name: text.down(text.skipUnread) }).click();
    await expect.poll(() => groupItems(page)).toEqual(["display.fullscreen", "skip.after_choices", "skip.unread"]);
    // Removing the picked setting keeps the group open on its neighbour.
    await block.getByRole("button", { name: text.remove(text.skipUnread) }).click();
    await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", "options.widget.skip.after_choices");
    await expect(page.getByTestId("v2-inspector").getByTestId("list-options-items-note")).toBeVisible();
  });

  // #v4uehf4w: the preview names a group `options.group.<group.id>` like vn-core,
  // so a click on its title picks the group and opens its list.
  test(`a click on a group's title on the settings preview picks the group and opens its items (${locale})`, async ({ page }) => {
    await openScreens(page, locale);
    const overlay = page.getByTestId("visual-overlay");
    await page.getByTestId("strip-card-settings").click();
    await expect(overlay).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
    const inspector = page.getByTestId("v2-inspector");

    // The group's drawn title.
    const drawnTitle = (await page.frameLocator('iframe[title="player-preview"]').locator('[data-mock-el="options.group.display-access"] > div').first().boundingBox())!;
    const title = { x: drawnTitle.x + drawnTitle.width / 2, y: drawnTitle.y + drawnTitle.height / 2 };
    await page.mouse.click(title.x, title.y);
    await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "options.group.display-access");
    await expect(inspector).toHaveAttribute("data-owner", "options.group.display-access");
    await expect(inspector.getByTestId("list-options-items").locator("[data-list-row]")).toHaveCount(1);
    // #5viqyvy3: a settings group's own items come before its look ("More").
    await expect(inspector.locator(".v2-inspector-group").first()).toBeVisible();
    expect(
      await inspector.evaluate((root) => {
        const list = root.querySelector('[data-testid="list-options-items"]')!;
        const group = root.querySelector(".v2-inspector-group")!;
        return Boolean(list.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING);
      }),
    ).toBe(true);

    const firstTitle = (await page.frameLocator('iframe[title="player-preview"]').locator('[data-mock-el="options.group.display"] > div').first().boundingBox())!;
    await page.mouse.click(firstTitle.x + firstTitle.width / 2, firstTitle.y + firstTitle.height / 2);
    await expect(inspector).toHaveAttribute("data-owner", "options.group.display");
    const items = inspector.getByTestId("list-options-items");
    await expect(items.locator("[data-list-row]")).toHaveCount(3);
    await expect(items.locator('[data-list-row][aria-current="true"]')).toHaveCount(0);

    // A row is still its setting, marked in its group's list.
    const drawnRow = (await page.frameLocator('iframe[title="player-preview"]').locator('[data-mock-el="options.widget.skip.unread"]').boundingBox())!;
    const row = { x: drawnRow.x + drawnRow.width / 2, y: drawnRow.y + drawnRow.height / 2 };
    await page.mouse.click(row.x, row.y);
    await expect(inspector).toHaveAttribute("data-owner", "options.widget.skip.unread");
    await expect(items.locator('[data-list-row][aria-current="true"]')).toHaveAttribute("data-list-row", "skip.unread");
  });

  test(`saves: the storage estimate follows the slots and warns above 4 MB (${locale})`, async ({ page }) => {
    await openScreens(page, locale);
    const all = await openAllSettingsFor(page, "save.pages");
    const estimate = all.getByTestId("save-storage-estimate");
    await updateTheme(page, (theme) => ({ ...theme, save_slots: { ...theme.save_slots, pages: { ...theme.save_slots.pages, enabled: false } } }));
    await expect(estimate).toContainText(locale === "ru" ? "Ручных слотов: 9" : "Manual slots: 9");
    await updateTheme(page, (theme) => ({
      ...theme,
      save_slots: { ...theme.save_slots, thumbnail: "small", columns: 2, rows: 3, pages: { ...theme.save_slots.pages, enabled: true, manual_pages: 10 } },
    }));
    await expect(estimate).toHaveText(text.estimate60);
    await expect(all.getByTestId("save-storage-warning")).toHaveCount(0);
    await updateTheme(page, (theme) => ({ ...theme, save_slots: { ...theme.save_slots, thumbnail: "large" } }));
    await expect(all.getByTestId("save-storage-warning")).toHaveText(text.overStorage);
    // The inspector shows the same line.
    await page.getByTestId("close-all-settings").click();
    await expect(page.getByTestId("v2-inspector").getByTestId("save-storage-estimate")).toBeVisible();
  });

  test(`player font choices: up to 3 with the reason, a licence problem on a choice, remove and reset (${locale})`, async ({ page }) => {
    await openScreens(page, locale);
    const all = await openAllSettingsFor(page, "game.dialogue.box");
    const block = all.getByTestId("list-font-choices");
    await expect(block.getByTestId("list-font-choices-counter")).toHaveText(text.counter(0));
    const add = block.getByTestId("list-font-choices-add");
    await add.click();
    // Adding opens the new choice's own fields.
    const fontFile = all.getByTestId("all-setting-fonts.player_choices[].path").getByLabel(text.choiceFont, { exact: true });
    await expect(fontFile).toBeVisible();
    await fontFile.selectOption("assets/fonts/LiberationSerif-Regular.ttf");
    await expect.poll(() => themeAt(page, "fonts.player_choices")).toEqual([
      { id: "choice_1", label: "Choice 1", roles: ["dialogue", "name"], path: "assets/fonts/LiberationSerif-Regular.ttf", license: "assets/fonts/LiberationSerif-LICENSE.txt" },
    ]);
    // The font brought its known licence along; without one the choice has a problem.
    await all.getByTestId("all-setting-fonts.player_choices[].license").locator("select").selectOption("");
    await expect(all.getByTestId("list-font-choices").locator(".theme-issue").filter({ hasText: text.licence })).toBeVisible();

    const list = all.getByTestId("list-font-choices");
    await list.getByTestId("list-font-choices-add").click();
    await all.getByTestId("list-font-choices").getByTestId("list-font-choices-add").click();
    await expect(all.getByTestId("list-font-choices-counter")).toHaveText(text.counter(3));
    await expect(all.getByTestId("list-font-choices-add")).toBeDisabled();
    await expect(all.getByTestId("list-font-choices-add-reason")).toHaveText(text.noMore);

    await all.getByTestId("list-font-choices").getByRole("button", { name: text.remove("Choice 2") }).click();
    await expect(all.getByTestId("list-font-choices-counter")).toHaveText(text.counter(2));
    await expect(all.getByTestId("list-font-choices-add")).toBeEnabled();
    await all.getByTestId("list-font-choices-reset").click();
    await expect(all.getByTestId("list-font-choices-counter")).toHaveText(text.counter(0));
    expect(await themeAt(page, "fonts.player_choices")).toEqual([]);
  });

  test(`active zones: add the default caption style without a frame, then add and remove its frame (${locale})`, async ({ page }) => {
    await openScreens(page, locale);
    const inspector = (await openAllSettingsFor(page, "game.hotspots.overlay"));
    await expect(inspector.getByTestId("list-caption-style-add")).toHaveText(text.addCaption);
    await inspector.getByTestId("list-caption-style-add").click();
    await expect(inspector.getByTestId("list-caption-style-add")).toHaveCount(0);
    expect(await themeAt(page, "captions.styles.default.frame")).toBeNull();
    expect(await themeAt(page, "captions.styles.default.size")).toBe(32);
    await inspector.getByTestId("list-caption-style").locator(".v2-list-label").click();
    const caption = page.getByTestId("v2-inspector");
    await expect(caption).toHaveAttribute("data-owner", "game.caption.default");
    const frame = caption.getByTestId("list-caption-frame");
    await expect(frame).toContainText(text.noFrame);
    // One "Frame" section: no fields of a frame that isn't there.
    await expect(caption.locator('[data-setting-path*=".frame."]')).toHaveCount(0);
    await frame.getByTestId("list-caption-frame-add").click();
    await expect(frame.getByTestId("list-caption-frame-add")).toHaveCount(0);
    await expect(caption.locator('[data-setting-path*=".frame."]').first()).toBeVisible();
    expect(await themeAt(page, "captions.styles.default.frame.mode")).toBe("nine_slice");
    await frame.getByTestId("list-caption-frame-remove").click();
    await expect(frame).toContainText(text.noFrame);
    await expect(caption.locator('[data-setting-path*=".frame."]')).toHaveCount(0);
    expect(await themeAt(page, "captions.styles.default.frame")).toBeNull();
  });

  test(`insert styles: default stays, a new style opens, removing it is undone (${locale})`, async ({ page }) => {
    await openScreens(page, locale);
    await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().setVisualSelectedId("game.insert.default"));
    const inspector = page.getByTestId("v2-inspector");
    await expect(inspector).toHaveAttribute("data-owner", "game.insert.default");
    const block = inspector.getByTestId("list-insert-styles");
    await expect(block.locator("[data-list-row]").first()).toContainText(locale === "ru" ? "Обычный" : "Default");
    await expect(block.locator('[data-list-row="default"] .v2-list-remove')).toBeDisabled();
    await expect(block).toContainText(text.keepDefault);
    // Ids are never shown as names.
    await expect(block).not.toContainText("style_");

    await block.getByTestId("list-insert-styles-add").click();
    await expect(inspector).toHaveAttribute("data-owner", "game.insert.style_1");
    expect(await themeAt(page, "inserts.styles.style_1.opacity")).toBe(1);
    const again = page.getByTestId("v2-inspector").getByTestId("list-insert-styles");
    await expect(again.locator('[data-list-row][aria-current="true"]')).toHaveAttribute("data-list-row", "style_1");
    await again.getByRole("button", { name: text.remove(text.style1) }).click();
    await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", "game.insert.default");
    expect(await themeAt(page, "inserts.styles.style_1")).toBeNull();
    await page.getByTestId("v2-inspector").getByTestId("list-insert-styles-note").getByRole("button", { name: text.undo }).click();
    await expect.poll(() => themeAt(page, "inserts.styles.style_1.opacity")).toBe(1);
  });
}
