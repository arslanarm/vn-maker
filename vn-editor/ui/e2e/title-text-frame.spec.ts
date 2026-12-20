// #6ht9abd8: the title text's inspector agrees with the stage. The frame
// encloses the drawn letters, «Reset position» shows only when there is a
// position to reset, and «Sticks to» lights the cell where the text sits (the
// cell a drag writes). Each runs in English and Russian.
import { expect, test, type Page } from "@playwright/test";

type Lang = "en" | "ru";
type Win = { __VN_EDITOR_STORE__: { getState: () => any } };
const T = {
  en: { open: "Open demo project", screens: "Screens", sticks: "Sticks to" },
  ru: { open: "Открыть демо-проект", screens: "Экраны", sticks: "Где стоит" },
} as const;
// The pad's cells in order, as `NinePointPad` draws them.
const CELLS = ["top_left", "top_center", "top_right", "center_left", "center", "center_right", "bottom_left", "bottom_center", "bottom_right"];

async function openTitle(page: Page, lang: Lang) {
  await page.goto("/");
  if (lang === "ru") await page.getByTestId("language-switch").selectOption("ru");
  await page.getByRole("button", { name: T[lang].open }).click();
  await page.getByRole("button", { name: T[lang].screens, exact: true }).click();
  const overlay = page.getByTestId("visual-overlay");
  await expect(overlay).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
  return overlay;
}

/** The drawn letters of the title, in page pixels. */
async function glyphs(page: Page) {
  const frame = page.frameLocator('iframe[title="player-preview"]');
  const text = frame.locator('[data-mock-text="title.title"]');
  await expect(text).toBeVisible();
  const inFrame = await text.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const r = range.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  });
  const iframe = (await page.locator('iframe[title="player-preview"]').boundingBox())!;
  return { x: iframe.x + inFrame.x, y: iframe.y + inFrame.y, w: inFrame.w, h: inFrame.h };
}

const positioning = (page: Page) =>
  page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().snapshot.theme?.title?.title_positioning ?? null);

async function litCell(page: Page, lang: Lang) {
  const pad = page.getByTestId("v2-inspector").getByRole("group", { name: T[lang].sticks });
  await expect(pad.locator('button[aria-pressed="true"]')).toHaveCount(1);
  const index = await pad.locator("button").evaluateAll((buttons) => buttons.findIndex((b) => b.getAttribute("aria-pressed") === "true"));
  return CELLS[index];
}

for (const lang of ["en", "ru"] as Lang[]) {
  test(`${lang}: the title text's frame, Reset position and Sticks to agree with the stage`, async ({ page }) => {
    await openTitle(page, lang);
    const letters = await glyphs(page);
    await page.mouse.click(letters.x + letters.w / 2, letters.y + letters.h / 2);
    const selected = page.getByTestId("visual-outline-selected");
    await expect(selected).toHaveAttribute("data-visual-element-id", "title.title");

    // 1. The frame encloses the drawn letters (1 px for the border).
    const frame = (await selected.boundingBox())!;
    expect(frame.x).toBeLessThanOrEqual(letters.x + 1);
    expect(frame.y).toBeLessThanOrEqual(letters.y + 1);
    expect(frame.x + frame.width).toBeGreaterThanOrEqual(letters.x + letters.w - 1);
    expect(frame.y + frame.height).toBeGreaterThanOrEqual(letters.y + letters.h - 1);

    // 2. Nothing to reset at Auto/Auto; 3. the lit cell is where the text sits.
    await expect(page.getByTestId("visual-reset-position")).toHaveCount(0);
    expect(await positioning(page)).toBeNull();
    const before = await litCell(page, lang);
    expect(before).not.toBe("top_left");
    // Showing it wrote nothing.
    expect(await page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().dirty)).toBe(false);

    // Move it a little: Reset appears and the saved cell is the one that was lit.
    const handle = (await page.getByTestId("visual-drag-move").boundingBox())!;
    await page.keyboard.down("Alt");
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x + handle.width / 2 + 30, handle.y + handle.height / 2 + 12, { steps: 5 });
    await page.mouse.up();
    await page.keyboard.up("Alt");
    await expect.poll(() => positioning(page)).not.toBeNull();
    expect((await positioning(page)).anchor).toBe(before);
    await expect(page.getByTestId("visual-reset-position")).toBeVisible();
    await expect.poll(() => litCell(page, lang)).toBe(before);

    // Reset: back to Auto, no button, the cell is computed again.
    await page.getByTestId("visual-reset-position").click();
    await expect.poll(() => positioning(page)).toBeNull();
    await expect(page.getByTestId("visual-reset-position")).toHaveCount(0);
    // The click on the button did not select what was under it.
    await expect(selected).toHaveAttribute("data-visual-element-id", "title.title");
    await expect.poll(() => litCell(page, lang)).toBe(before);
  });
}

test("the dialogue box at its usual place offers no Reset position", async ({ page }) => {
  const overlay = await openTitle(page, "en");
  await page.getByTestId("strip-card-game").click();
  await expect(overlay).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
  const box = (await overlay.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.95, box.y + box.height * 0.8);
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "game.dialogue.box");
  await expect(page.getByTestId("visual-drag-move")).toHaveCount(1);
  await expect(page.getByTestId("visual-reset-position")).toHaveCount(0);
});
