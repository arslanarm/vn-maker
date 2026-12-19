import { expect, test, type Locator, type Page } from "@playwright/test";
import { panel } from "./v2";

const TEXT = {
  en: { open: "Open demo project", showAs: "Show as", box: "Dialogue box", caption: "Caption" },
  ru: { open: "Открыть демо-проект", showAs: "Показать как", box: "Окно диалога", caption: "Субтитр" },
} as const;

type Box = { x: number; y: number; width: number; height: number };

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  if (!box) throw new Error("no bounding box");
  return box;
}

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

for (const locale of ["en", "ru"] as const) {
  test(`caption frame, hit-test and text field follow the caption's rect; switching to Dialogue box moves them to the box (${locale})`, async ({ page }) => {
    const t = TEXT[locale];
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.addInitScript((l) => localStorage.setItem("vn-editor-locale", l), locale);
    await page.goto("/");
    await page.getByRole("button", { name: t.open }).click();
    await page.getByTestId("moment-strip").waitFor({ timeout: 30_000 });
    await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
    await page.locator(".v2-new-moment").click();
    await page.getByTestId("moment-add-type-caption").click();
    await expect(page.getByTestId("story-stage")).toHaveAttribute("data-stage-mode", "live", { timeout: 30_000 });

    const field = page.locator(".stage-text-field");
    await expect(field).toBeFocused({ timeout: 10_000 });
    await page.keyboard.type("Caption at top");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("stage-text")).toHaveCount(0);

    const player = page.frameLocator('iframe[data-testid="preview-frame"]');
    const captionDrawn = player.locator("#still-line.caption");
    await expect(captionDrawn).toBeVisible();
    const selected = page.getByTestId("stage-selected");
    await expect(selected).toHaveAttribute("data-stage-id", "game.dialogue.caption");
    const captionBox = await boxOf(captionDrawn);
    const selectedCaption = await boxOf(selected);
    expect(overlaps(selectedCaption, captionBox)).toBe(true);
    // The caption is in the top half of the stage, not on the dialogue box.
    const stageBox = (await boxOf(page.getByTestId("story-stage")))!;
    expect(selectedCaption.y + selectedCaption.height / 2).toBeLessThan(stageBox.y + stageBox.height / 2);
    await expect(page.locator('[data-stage-item="game.dialogue.caption"]')).toBeAttached();
    await expect(page.locator('[data-stage-item="game.dialogue.box"]')).toHaveCount(0);

    // Dialogue box: the line is now the box's text, and its frame moves there.
    const inspector = panel(page);
    const showAs = inspector.getByRole("radiogroup", { name: t.showAs });
    await showAs.getByRole("radio", { name: t.box }).click();
    await expect(page.locator('[data-stage-item="game.dialogue.caption"]')).toHaveCount(0);
    const boxText = page.locator('[data-stage-item="game.dialogue.text"]');
    await expect(boxText).toBeAttached({ timeout: 10_000 });
    await expect(selected).toHaveAttribute("data-stage-id", "game.dialogue.text");
    const dialogueDrawn = player.locator("#still-line:not(.caption)");
    await expect(dialogueDrawn).toBeVisible();
    const dialogueBox = await boxOf(dialogueDrawn);
    const selectedDialogue = await boxOf(selected);
    expect(overlaps(selectedDialogue, dialogueBox)).toBe(true);
    expect(selectedDialogue.y + selectedDialogue.height / 2).toBeGreaterThan(stageBox.y + stageBox.height / 2);

    // Back to Caption: selection follows the line again.
    await showAs.getByRole("radio", { name: t.caption }).click();
    await expect(page.locator('[data-stage-item="game.dialogue.caption"]')).toBeAttached({ timeout: 10_000 });
    await expect(selected).toHaveAttribute("data-stage-id", "game.dialogue.caption");
    expect(overlaps(await boxOf(selected), await boxOf(captionDrawn))).toBe(true);
  });
}
