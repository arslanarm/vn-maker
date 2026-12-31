// #d3eya88g: a click on a save or load slot selects it, also without pages.
// Cards move and resize as with pages. The game places the rows of a list, so
// no drag, resize or arrow key on them may touch the project: no change, no
// undo step, no "unsaved" mark.
import { expect, test, type Page } from "@playwright/test";

type Lang = "en" | "ru";
const T = {
  en: {
    open: "Open demo project",
    screens: "Screens",
    slots: "Save slots",
    link: "Menu button style →",
    shared: "Shared by all game menus",
    hint: "The game places the rows between the heading and the hint. To place the slots yourself, choose “Cards”.",
    pages: "Pages are on: slots are laid out page by page, so this choice has no effect for now.",
    cards: "Cards",
  },
  ru: {
    open: "Открыть демо-проект",
    screens: "Экраны",
    slots: "Ячейки сохранения",
    link: "Вид кнопок меню →",
    shared: "Общий для всех меню игры",
    hint: "Место строк выбирает игра: между заголовком и подсказкой. Чтобы поставить ячейки самому, выберите «Карточки».",
    pages: "Включены страницы: слоты раскладываются по страницам, этот выбор пока не действует.",
    cards: "Карточки",
  },
} as const;
const PLACE = { anchor: "top_left", offset: { x: 90, y: 100 } };

async function openScreen(page: Page, lang: Lang, screen: string, slots: Record<string, unknown>) {
  await page.addInitScript((value) => localStorage.setItem("vn-editor-locale", value), lang);
  await page.goto("/");
  await page.getByRole("button", { name: T[lang].open }).click();
  await page.getByRole("button", { name: T[lang].screens, exact: true }).click();
  await page.getByTestId(`strip-card-${screen}`).click();
  await setSlots(page, slots);
  // The slots of a project just opened: saved, nothing to undo.
  await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().save());
  await expect.poll(() => page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().dirty)).toBe(false);
  await ready(page);
}

const setSlots = (page: Page, slots: Record<string, unknown>) =>
  page.evaluate((change) => {
    const store = (window as any).__VN_EDITOR_STORE__.getState();
    const theme = structuredClone(store.snapshot.theme);
    const { pages, ...rest } = change as any;
    Object.assign(theme.save_slots, rest);
    if (pages !== undefined) theme.save_slots.pages.enabled = pages;
    store.updateTheme(theme);
  }, slots);

const ready = (page: Page) =>
  expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-player", "ready", { timeout: 15_000 });

/** Everything an edit would change. */
const project = (page: Page) =>
  page.evaluate(() => {
    const { snapshot, dirty, historyRevision } = (window as any).__VN_EDITOR_STORE__.getState();
    return JSON.stringify([snapshot.project, snapshot.theme, snapshot.screens, dirty, historyRevision]);
  });
const savedPlace = (page: Page) =>
  page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().snapshot.theme.save_slots.grid_positioning ?? null);

/** The middle of the right end of a drawn slot: no picture there. */
async function onSlot(page: Page, index: number) {
  const box = (await page.frameLocator('iframe[title="player-preview"]').locator(`[data-mock-el="save.slot.${index}"]`).boundingBox())!;
  return { x: box.x + box.width - 8, y: box.y + box.height / 2, box };
}

async function drag(page: Page, from: { x: number; y: number }, dx: number, dy: number) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 5 });
  await page.mouse.up();
}

for (const lang of ["en", "ru"] as const) {
  const l = T[lang];

  for (const screen of ["save", "load"]) {
    test(`a row of the ${screen} list is selected and stays where the game puts it (${lang})`, async ({ page }) => {
      await openScreen(page, lang, screen, { layout: "list", pages: false, grid_positioning: PLACE });
      const before = await project(page);
      const selected = page.getByTestId("visual-outline-selected");
      const inspector = page.getByTestId("v2-inspector");

      const row = await onSlot(page, 7);
      await page.mouse.click(row.x, row.y);
      await expect(selected).toHaveAttribute("data-visual-element-id", "save.slot.7");
      const frame = (await selected.boundingBox())!;
      expect(Math.abs(frame.y - row.box.y)).toBeLessThan(2);
      expect(Math.abs(frame.height - row.box.height)).toBeLessThan(2);

      // Only what acts on a list, under the name of the slots.
      await expect(inspector.locator("h3")).toHaveText(l.slots);
      await expect(page.getByTestId("visual-outline-selected-label")).toHaveText(l.slots);
      const shown = await inspector.locator('[data-testid^="inspector-setting-"]').evaluateAll((rows) => rows.map((r) => r.getAttribute("data-testid")));
      expect(shown).toEqual(["thumbnail", "layout", "empty_align", "back_button"].map((key) => `inspector-setting-save_slots.${key}`));
      await expect(page.getByTestId("slot-pages-note")).toHaveCount(0);

      // Nothing to take hold of.
      await expect(page.getByTestId("visual-drag-root")).toHaveCount(0);
      await expect(page.locator('[data-testid^="visual-handle-"]')).toHaveCount(0);
      await expect(page.getByTestId("visual-list-hint")).toHaveCount(0);

      // From the middle, and from a corner where cards have a handle.
      const corner = { x: row.box.x + row.box.width - 1, y: row.box.y + row.box.height - 1 };
      for (const from of [row, corner]) {
        await drag(page, from, -60, -90);
        await expect(page.getByTestId("visual-list-hint")).toHaveText(l.hint);
        // The row the drag began on, not the one it ended over.
        await expect(selected).toHaveAttribute("data-visual-element-id", "save.slot.7");
      }
      await page.getByTestId("visual-overlay").focus();
      for (const key of ["ArrowLeft", "ArrowUp", "Shift+ArrowRight", "ArrowDown"]) await page.keyboard.press(key);
      expect(await project(page)).toBe(before);

      // A plain click takes the hint away.
      await page.mouse.click(row.x, row.y);
      await expect(page.getByTestId("visual-list-hint")).toHaveCount(0);
      expect(await project(page)).toBe(before);
    });
  }

  test(`the list panel leads to the look of the menu buttons (${lang})`, async ({ page }) => {
    await openScreen(page, lang, "pause", { layout: "list", pages: false });
    const inspector = page.getByTestId("v2-inspector");
    const panel = () => inspector.evaluate((node) => ({ owner: (node as HTMLElement).dataset.owner, title: node.querySelector("h3")?.textContent, rows: Array.from(node.querySelectorAll('[data-testid^="inspector-setting-"]'), (row) => row.getAttribute("data-testid")) }));
    // What a click on a menu button opens.
    const button = (await page.frameLocator('iframe[title="player-preview"]').locator('[data-mock-el="menus.button.0"]').boundingBox())!;
    await page.mouse.click(button.x + 10, button.y + button.height / 2);
    await expect(inspector).toHaveAttribute("data-owner", "menus.button.0");
    const clicked = await panel();

    await page.getByTestId("strip-card-save").click();
    await ready(page);
    const row = await onSlot(page, 1);
    await page.mouse.click(row.x, row.y);
    await expect(inspector).toHaveAttribute("data-owner", "save.slot.1");
    await expect(page.getByTestId("slot-buttons")).toContainText(l.shared);
    await expect(page.getByTestId("slot-buttons-link")).toHaveText(l.link);
    await page.getByTestId("slot-buttons-link").click();
    await expect(inspector).toHaveAttribute("data-owner", "menus.button.0");
    expect(await panel()).toEqual(clicked);
  });

  test(`cards without pages are selected and moved, and take the place saved before the list (${lang})`, async ({ page }) => {
    await openScreen(page, lang, "save", { layout: "list", pages: false, grid_positioning: PLACE });
    const row = await onSlot(page, 0);
    await page.mouse.click(row.x, row.y);
    // Another setting of the list leaves the unused place alone.
    await setSlots(page, { thumbnail: "off" });
    await ready(page);
    expect(await savedPlace(page)).toEqual(PLACE);
    await page.getByTestId("inspector-setting-save_slots.layout").getByText(l.cards, { exact: true }).click();
    await ready(page);
    expect(await savedPlace(page)).toEqual(PLACE);
    const stage = (await page.getByTestId("visual-overlay").boundingBox())!;
    const first = await onSlot(page, 0);
    expect((first.box.x - stage.x) / stage.width).toBeCloseTo(90 / 1280, 2);
    expect((first.box.y - stage.y) / stage.height).toBeCloseTo(100 / 720, 2);
    await expect(page.getByTestId("slot-buttons")).toHaveCount(0);

    const card = await onSlot(page, 3);
    await page.mouse.click(card.x, card.y);
    await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "save.slot.3");
    await expect(page.getByTestId("inspector-setting-save_slots.card.background")).toBeVisible();
    // The label of the whole grid selects it; then it drags.
    await page.getByTestId("visual-parent-label").click();
    await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "save.slots");
    await expect(page.getByTestId("visual-handle-se")).toBeVisible();
    const box = (await page.getByTestId("visual-drag-move").boundingBox())!;
    await drag(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, 24, 18);
    await expect.poll(() => savedPlace(page)).not.toEqual(PLACE);
    await expect(page.getByTestId("visual-list-hint")).toHaveCount(0);
  });

  test(`with pages on the choice of list or cards says it has no effect (${lang})`, async ({ page }) => {
    await openScreen(page, lang, "save", { layout: "list", pages: true });
    const card = await onSlot(page, 1);
    await page.mouse.click(card.x, card.y);
    await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "save.slot.1");
    // Pages show cards: their settings and their place are all there.
    await expect(page.getByTestId("inspector-setting-save_slots.card.background")).toBeVisible();
    await expect(page.getByTestId("slot-buttons")).toHaveCount(0);
    await expect(page.getByTestId("slot-pages-note")).toHaveText(l.pages);
    await page.getByTestId("open-all-settings").click();
    await expect(page.getByTestId("all-setting-save_slots.layout").getByTestId("slot-pages-note")).toHaveText(l.pages);
    await page.getByTestId("close-all-settings").click();
    await setSlots(page, { pages: false });
    await expect(page.getByTestId("v2-inspector")).toBeVisible();
    await expect(page.getByTestId("slot-pages-note")).toHaveCount(0);
  });
}

// #5yss4mb5: where "— empty —" stands in a list.
const ALIGN = {
  en: {
    label: "Empty slot label",
    left: "Left",
    centered: "Centered",
    note: "Only applies to a list without pages. On cards the label is always on the left.",
    arranged: "Arranged as",
  },
  ru: {
    label: "Подпись пустого слота",
    left: "Слева",
    centered: "По центру",
    note: "Действует только в списке без страниц. На карточках подпись всегда слева.",
    arranged: "Раскладка",
  },
} as const;
const EMPTY_ALIGN = "save_slots.empty_align";

/** From the left edge of the first row to its words, in parts of the row. */
const indent = (page: Page) =>
  page.frameLocator('iframe[title="player-preview"]').locator('[data-mock-el="save.slot.0"]').evaluate((row) => {
    const words = document.createRange();
    words.selectNodeContents(row);
    const box = row.getBoundingClientRect();
    return (words.getBoundingClientRect().left - box.left) / box.width;
  });
const savedAlign = (page: Page) =>
  page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().snapshot.theme.save_slots?.empty_align ?? null);

for (const lang of ["en", "ru"] as const) {
  const l = ALIGN[lang];

  test(`the label of an empty slot moves to the left from the list panel, undo puts it back (${lang})`, async ({ page }) => {
    await openScreen(page, lang, "save", { layout: "list", pages: false, thumbnail: "off" });
    const row = await onSlot(page, 2);
    await page.mouse.click(row.x, row.y);
    const setting = page.getByTestId("v2-inspector").getByTestId(`inspector-setting-${EMPTY_ALIGN}`);
    await expect(setting).toContainText(l.label);
    await expect(page.getByTestId("v2-inspector").getByTestId("inspector-setting-save_slots.layout")).toContainText(l.arranged);
    expect(await indent(page)).toBeGreaterThan(0.3);

    await setting.getByText(l.left, { exact: true }).click();
    await expect.poll(() => savedAlign(page)).toBe("left");
    await expect.poll(() => indent(page)).toBeLessThan(0.05);

    await page.getByTestId("history-undo").click();
    await expect.poll(() => indent(page)).toBeGreaterThan(0.3);
    expect(await savedAlign(page)).not.toBe("left");
  });

  for (const [name, slots] of [
    ["cards", { layout: "grid", pages: false }],
    ["pages", { layout: "list", pages: true }],
  ] as const) {
    test(`${name} have no empty label setting in the panel and say why in All settings (${lang})`, async ({ page }) => {
      await openScreen(page, lang, "save", slots);
      const card = await onSlot(page, 0);
      await page.mouse.click(card.x, card.y);
      const inspector = page.getByTestId("v2-inspector");
      await expect(inspector.getByTestId("inspector-setting-save_slots.layout")).toBeVisible();
      await expect(inspector.getByTestId(`inspector-setting-${EMPTY_ALIGN}`)).toHaveCount(0);

      await page.getByTestId("open-all-settings").click();
      const row = page.getByTestId("v2-all-settings").getByTestId(`all-setting-${EMPTY_ALIGN}`);
      await expect(row).toHaveClass(/v2-inactive/);
      await expect(row.getByTestId("slot-list-only-note")).toHaveText(l.note);
      await setSlots(page, { layout: "list", pages: false });
      await expect(row).not.toHaveClass(/v2-inactive/);
      await expect(row.getByTestId("slot-list-only-note")).toHaveCount(0);
      await expect(row.getByText(l.centered, { exact: true })).toBeVisible();
    });
  }
}
