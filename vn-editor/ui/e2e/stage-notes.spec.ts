// #uda4n6az: a stage note is neutral (nothing is wrong, it changes this
// moment), and violet only when the change reaches every scene.
import { expect, test, type Page } from "@playwright/test";
import { everyStep, panel } from "./v2";

const TEXT = {
  en: { open: "Open demo project", deleted: "Step deleted.", everywhere: "Changed in every scene.", undo: "Undo" },
  ru: { open: "Открыть демо-проект", deleted: "Шаг удалён.", everywhere: "Изменено во всех сценах.", undo: "Отменить" },
} as const;

const CHROME = "rgb(31, 31, 33)"; // --v2-chrome
const RAISE = "rgb(42, 42, 45)"; // --v2-raise
const ALL_BG = "rgb(59, 36, 80)"; // --v2-all-bg
const ALL = "rgb(219, 160, 255)"; // --v2-all

const look = (page: Page, selector: string) =>
  page.locator(selector).evaluate((node) => {
    const css = getComputedStyle(node);
    return { background: css.backgroundColor, border: css.borderTopColor };
  });

async function openDemo(page: Page, locale: "en" | "ru") {
  await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
  await page.goto("/");
  await page.getByRole("button", { name: TEXT[locale].open }).click();
  await expect(page.getByTestId("moment-strip")).toBeVisible();
  await expect(page.getByTestId("story-stage")).toHaveAttribute("data-stage-mode", "live", { timeout: 30_000 });
}

for (const locale of ["en", "ru"] as const) {
  test(`a step's Undo note is neutral; a change in every scene is violet (${locale})`, async ({ page }) => {
    const text = TEXT[locale];
    await openDemo(page, locale);

    // This moment only: deleting a step.
    await everyStep(page);
    await page.getByTestId("strip-step-2").click();
    await panel(page).getByTestId("stage-delete-step").click();
    const note = page.getByTestId("stage-note");
    await expect(note).toContainText(text.deleted);
    await expect(note).toHaveAttribute("data-reach", "here");
    expect(await look(page, '[data-testid="stage-note"]')).toEqual({ background: CHROME, border: "rgb(58, 58, 62)" });
    expect((await look(page, '[data-testid="stage-note"] button')).background).toBe(RAISE);
    await note.getByRole("button", { name: text.undo }).click();
    await expect(note).toHaveCount(0);

    // Every scene: nudging the dialogue box, which is one for the whole game.
    // A line's step, so the box is on the stage (as in the player, the mock
    // names the box only while a line is shown).
    await page.getByTestId("strip-step-3").click();
    const stage = page.getByTestId("story-stage");
    const dialogue = (await page.locator('[data-stage-item="game.dialogue.box"]').boundingBox())!;
    await page.mouse.click(dialogue.x + 6, dialogue.y + dialogue.height - 12);
    await expect(page.getByTestId("stage-selected")).toHaveAttribute("data-stage-id", "game.dialogue.box");
    await stage.focus();
    await page.keyboard.press("ArrowUp");
    await expect(note).toContainText(text.everywhere);
    await expect(note).toHaveAttribute("data-reach", "all");
    expect(await look(page, '[data-testid="stage-note"]')).toEqual({ background: ALL_BG, border: ALL });
  });
}
