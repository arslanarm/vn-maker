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

function contains(outer: Box, inner: Box, tolerance = 4): boolean {
  return outer.x <= inner.x + tolerance
    && outer.x + outer.width >= inner.x + inner.width - tolerance
    && outer.y <= inner.y + tolerance
    && outer.y + outer.height >= inner.y + inner.height - tolerance;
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
    const selected = page.getByTestId("stage-selected");
    await expect(selected).toHaveAttribute("data-stage-id", "game.dialogue.caption");
    const bar = page.getByTestId("stage-format-bar");
    const tag = selected.locator(".stage-tag");
    await expect(bar).toBeVisible();
    await expect(tag).toBeVisible();
    // The formatting bar never covers the selected line's label or the text.
    await expect.poll(async () => overlaps(await boxOf(bar), await boxOf(tag))).toBe(false);
    const playerEarly = page.frameLocator('iframe[data-testid="preview-frame"]');
    const captionEditing = playerEarly.locator("#still-line.caption .still-text");
    await expect(captionEditing).toHaveText("Caption at top");
    await expect.poll(async () => overlaps(await boxOf(bar), await boxOf(captionEditing))).toBe(false);
    // The visible field the artist types in lies inside the selected frame.
    await expect.poll(async () => contains(await boxOf(selected), await boxOf(field))).toBe(true);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("stage-text")).toHaveCount(0);

    const player = page.frameLocator('iframe[data-testid="preview-frame"]');
    const captionDrawn = player.locator("#still-line.caption");
    const captionText = player.locator("#still-line.caption .still-text");
    await expect(captionDrawn).toBeVisible();
    await expect(captionText).toBeVisible();
    // The frame contains the drawn caption text (not just a few pixels of it).
    await expect.poll(async () => contains(await boxOf(selected), await boxOf(captionText))).toBe(true);
    // The caption is in the top half of the stage, not on the dialogue box.
    const stageBox = await boxOf(page.getByTestId("story-stage"));
    const selectedCaption = await boxOf(selected);
    expect(selectedCaption.y + selectedCaption.height / 2).toBeLessThan(stageBox.y + stageBox.height / 2);
    await expect(page.locator('[data-stage-item="game.dialogue.caption"]')).toBeAttached();
    await expect(page.locator('[data-stage-item="game.dialogue.box"]')).toHaveCount(0);

    // Dialogue box: the line is now the box's text, its frame moves there, and
    // the mock no longer draws the caption.
    const inspector = panel(page);
    const showAs = inspector.getByRole("radiogroup", { name: t.showAs });
    await showAs.getByRole("radio", { name: t.box }).click();
    await expect(page.locator('[data-stage-item="game.dialogue.caption"]')).toHaveCount(0);
    const boxText = page.locator('[data-stage-item="game.dialogue.text"]');
    await expect(boxText).toBeAttached({ timeout: 10_000 });
    await expect(selected).toHaveAttribute("data-stage-id", "game.dialogue.text");
    await expect(player.locator("#still-line.caption")).toHaveCount(0);
    const dialogueDrawn = player.locator("#still-line:not(.caption)");
    await expect(dialogueDrawn).toBeVisible();
    const dialogueText = player.locator("#still-line:not(.caption) .still-text");
    await expect(dialogueText).toBeVisible();
    await expect.poll(async () => contains(await boxOf(selected), await boxOf(dialogueText))).toBe(true);
    const selectedDialogue = await boxOf(selected);
    expect(selectedDialogue.y + selectedDialogue.height / 2).toBeGreaterThan(stageBox.y + stageBox.height / 2);

    // Back to Caption: selection follows the line again and the frame contains it.
    await showAs.getByRole("radio", { name: t.caption }).click();
    await expect(page.locator('[data-stage-item="game.dialogue.caption"]')).toBeAttached({ timeout: 10_000 });
    await expect(selected).toHaveAttribute("data-stage-id", "game.dialogue.caption");
    await expect(captionText).toBeVisible();
    await expect.poll(async () => contains(await boxOf(selected), await boxOf(captionText))).toBe(true);
  });
}
