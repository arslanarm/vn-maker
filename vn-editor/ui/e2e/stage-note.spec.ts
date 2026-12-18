import { expect, test, type Page } from "@playwright/test";

// F14/F20 of reports/qa-stage-editing: a note on the stage stays long enough
// to reach its Undo — at least 8 s, then until the next action; never while
// the pointer is on it; at once gone after Undo.

const LOCALES = [
  { locale: "en", open: "Open demo project", everywhere: /every scene/i },
  { locale: "ru", open: "Открыть демо-проект", everywhere: /во всех сценах/i },
] as const;

async function boxNote(page: Page) {
  await page.locator('[data-stage-item="game.dialogue.box"]').focus();
  await expect(page.getByTestId("stage-selected")).toHaveAttribute("data-stage-id", "game.dialogue.box");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.up("ArrowUp");
  const note = page.getByTestId("stage-note");
  await expect(note).toBeVisible();
  return note;
}

for (const { locale, open, everywhere } of LOCALES) {
  test(`${locale}: a note stays 8 s, then goes with the next action; held by the pointer; gone after Undo`, async ({ page }) => {
    await page.clock.install();
    await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
    await page.goto("/");
    await page.getByRole("button", { name: open }).click();
    await page.getByTestId("moment-0").click();
    await expect(page.getByTestId("story-stage")).toHaveAttribute("data-stage-mode", "live", { timeout: 30_000 });

    const note = await boxNote(page);
    await expect(note).toContainText(everywhere);
    await expect(note).toHaveAttribute("role", "status");
    // Something else happens early: the note still stays its 8 s.
    await page.keyboard.press("Escape");
    await page.clock.runFor(7_000);
    await expect(note).toBeVisible();
    await page.clock.runFor(1_500);
    await expect(note).toHaveCount(0);

    // While the pointer is over it, it stays however long.
    const held = await boxNote(page);
    await held.hover();
    await page.clock.runFor(40_000);
    await expect(held).toBeVisible();
    await page.mouse.move(5, 5);
    await page.clock.runFor(500);
    await expect(held).toHaveCount(0);

    // Undo takes it away at once: the change it speaks of is gone.
    await boxNote(page);
    await page.getByTestId("history-undo").click();
    await page.clock.runFor(300);
    await expect(page.getByTestId("stage-note")).toHaveCount(0);
  });
}
