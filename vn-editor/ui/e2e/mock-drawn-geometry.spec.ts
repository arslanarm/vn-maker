// #p3p8bhew: the web mock reports the rectangles of what it draws, as the
// player does, so the editor's frames lie on the drawing:
// - the help rows frame and each row's thin frame lie on the drawn rows;
// - the help tabs are drawn, one per section, and framed where they are;
// - a dragged title text moves together with its frame.
// Each runs in English and Russian.
import { expect, test, type Locator, type Page } from "@playwright/test";

type Lang = "en" | "ru";
type Box = { x: number; y: number; width: number; height: number };
type Win = { __VN_EDITOR_STORE__: { getState: () => any } };
const T = {
  en: { open: "Open demo project", screens: "Screens" },
  ru: { open: "Открыть демо-проект", screens: "Экраны" },
} as const;

const player = (page: Page) => page.frameLocator('iframe[title="player-preview"]');

async function openScreens(page: Page, lang: Lang) {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  if (lang === "ru") await page.getByTestId("language-switch").selectOption("ru");
  await page.getByRole("button", { name: T[lang].open }).click();
  await page.getByRole("button", { name: T[lang].screens, exact: true }).click();
  await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
}

async function box(locator: Locator): Promise<Box> {
  await expect(locator).toBeVisible();
  return (await locator.boundingBox())!;
}

/** `outer` contains `inner`, give or take `slack` px (a frame's border). */
function contains(outer: Box, inner: Box, slack = 1.5) {
  expect(outer.x).toBeLessThanOrEqual(inner.x + slack);
  expect(outer.y).toBeLessThanOrEqual(inner.y + slack);
  expect(outer.x + outer.width).toBeGreaterThanOrEqual(inner.x + inner.width - slack);
  expect(outer.y + outer.height).toBeGreaterThanOrEqual(inner.y + inner.height - slack);
}

function same(a: Box, b: Box, slack = 1.5) {
  contains(a, b, slack);
  contains(b, a, slack);
}

async function click(page: Page, target: Box) {
  await page.mouse.click(target.x + target.width / 2, target.y + target.height / 2);
}

/** The drawn letters of a title text, in page pixels. */
async function letters(page: Page, id: string): Promise<Box> {
  const text = player(page).locator(`[data-mock-text="${id}"]`);
  await expect(text).toBeVisible();
  const inFrame = await text.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const r = range.getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height };
  });
  const iframe = (await page.locator('iframe[title="player-preview"]').boundingBox())!;
  return { x: iframe.x + inFrame.x, y: iframe.y + inFrame.y, width: inFrame.width, height: inFrame.height };
}

for (const lang of ["en", "ru"] as Lang[]) {
  test(`${lang}: the help rows and tabs are framed where the preview draws them`, async ({ page }) => {
    await openScreens(page, lang);
    await page.getByTestId("strip-card-help").click();
    await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-supported", "1");
    const help = (await page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().snapshot.screens.help)) as Array<{ title: string; rows: unknown[] }>;

    // Every section has its tab, with its title.
    const tabs = player(page).locator("[data-mock-help-tab]");
    await expect(tabs).toHaveText(help.map((section) => section.title));

    for (const [section, rowCount] of help.map((item, index) => [index, item.rows.length] as const)) {
      if (section > 0) {
        await click(page, await box(tabs.nth(section)));
        await expect(player(page).locator('[data-mock-help="tabs"]')).toHaveAttribute("data-mock-help-shown", String(section));
        await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-supported", "1");
      }
      // The shown section's rows, one drawn row each.
      const rows = player(page).locator("[data-mock-help-row]");
      await expect(rows).toHaveCount(rowCount);
      for (let row = 0; row < rowCount; row += 1) {
        const drawn = await box(rows.nth(row));
        await click(page, drawn);
        await expect.poll(async () => page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().visualHelpRow)).toEqual({ section, row });
        // The thin frame is on this row, the element's frame on all of them.
        same(await box(page.getByTestId("visual-outline-row")), drawn);
        const all = await box(page.getByTestId("visual-outline-selected"));
        for (let other = 0; other < rowCount; other += 1) contains(all, await box(rows.nth(other)));
      }
    }

    // The tabs element frames every drawn tab.
    // The preview opens the first section on a new page; the shown tab is bold,
    // so the tabs are not as wide as before: measure on that page.
    await click(page, await box(tabs.first()));
    await expect(player(page).locator('[data-mock-help="tabs"]')).toHaveAttribute("data-mock-help-shown", "0");
    await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-supported", "1");
    await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "help.tabs");
    const tabsFrame = await box(page.getByTestId("visual-outline-selected"));
    for (let tab = 0; tab < help.length; tab += 1) contains(tabsFrame, await box(tabs.nth(tab)));
    // Looking around wrote nothing.
    expect(await page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().dirty)).toBe(false);
  });

  test(`${lang}: a dragged title text moves together with its frame`, async ({ page }) => {
    await openScreens(page, lang);
    const frameEl = page.locator('iframe[title="player-preview"]');
    await expect(frameEl).toHaveAttribute("data-preview-ready", "1");
    const before = await letters(page, "title.title");
    await click(page, before);
    const selected = page.getByTestId("visual-outline-selected");
    await expect(selected).toHaveAttribute("data-visual-element-id", "title.title");
    contains(await box(selected), before);

    const handle = await box(page.getByTestId("visual-drag-move"));
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x + handle.width / 2 + 60, handle.y + handle.height / 2 + 40, { steps: 6 });
    await page.mouse.up();
    await expect
      .poll(() => page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().snapshot.theme?.title?.title_positioning ?? null))
      .not.toBeNull();
    // The preview reloads at an address with the offset: measure that one.
    await expect(frameEl).toHaveAttribute("src", /title_off=/);
    await expect(frameEl).toHaveAttribute("data-preview-ready", "1");

    // The letters moved by the drag, and the frame is still on them.
    await expect.poll(async () => (await letters(page, "title.title")).x - before.x).toBeGreaterThan(30);
    // Down as well: the mock honours the anchor the drag writes (#ct5qqije).
    await expect.poll(async () => (await letters(page, "title.title")).y - before.y).toBeGreaterThan(20);
    await expect.poll(async () => {
      const frame = await box(selected);
      const drawn = await letters(page, "title.title");
      return frame.x <= drawn.x + 1.5 && frame.x + frame.width >= drawn.x + drawn.width - 1.5 && frame.y <= drawn.y + 1.5 && frame.y + frame.height >= drawn.y + drawn.height - 1.5;
    }).toBe(true);

    // Reset puts the letters back where they were.
    await page.getByTestId("visual-reset-position").click();
    await expect(frameEl).not.toHaveAttribute("src", /title_off=/);
    await expect(frameEl).toHaveAttribute("data-preview-ready", "1");
    await expect.poll(async () => Math.abs((await letters(page, "title.title")).x - before.x)).toBeLessThan(1);
    same(await letters(page, "title.title"), before, 1);
  });
}
