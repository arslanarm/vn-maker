import { expect, test, type Page } from "@playwright/test";

// The reverse highlight (a field of the inspector lights its element on the
// stage) lives only while the field that lit it is focused and mounted
// (#n4hp57nh): a new selection, another screen or leaving the visual editor
// clears it.

const TEXT = {
  en: { demo: "Open demo project", screens: "Screens", scenes: "Scenes" },
  ru: { demo: "Открыть демо-проект", screens: "Экраны", scenes: "Сцены" },
} as const;

async function openGamePreview(page: Page, lang: "en" | "ru") {
  await page.addInitScript((value) => localStorage.setItem("vn-editor-locale", value), lang);
  await page.goto("/");
  await page.getByRole("button", { name: TEXT[lang].demo }).click();
  await page.getByRole("button", { name: TEXT[lang].screens, exact: true }).click();
  const overlay = page.getByTestId("visual-overlay");
  await expect(overlay).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
  await page.getByTestId("strip-card-game").click();
  const frame = page.locator('iframe[title="player-preview"]');
  await expect(frame).toHaveAttribute("src", /screen=game/);
  await expect(frame).toHaveAttribute("data-preview-ready", "1");
  await expect(overlay).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
  return overlay;
}

/** Clicks a drawn node of the mock: hover until the overlay names it, so the click lands on the drawn preview. */
async function clickDrawn(page: Page, selector: string, id: string) {
  const player = page.frameLocator('iframe[title="player-preview"]');
  await expect(async () => {
    const box = (await player.locator(selector).boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await expect(page.getByTestId("visual-outline-hover")).toHaveAttribute("data-visual-element-id", id, { timeout: 1000 });
  }).toPass();
  const box = (await player.locator(selector).boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", id);
}

/** Selects the quick menu's Save button and lights its reverse highlight from a field of the inspector. */
async function lightSave(page: Page) {
  await clickDrawn(page, '[data-mock-quick-button="save"]', "game.quick.button.save");
  const inspector = page.getByTestId("v2-inspector");
  await expect(inspector).toHaveAttribute("data-owner", "game.quick.button.save");
  await inspector.locator("[data-setting-path]").first().locator("input,button,select,textarea").first().focus();
  await expect(page.getByTestId("visual-outline-reverse")).toHaveAttribute("data-visual-element-id", "game.quick.button.save");
}

async function moveAway(page: Page) {
  await page.mouse.move(2, 2);
  await expect(page.getByTestId("visual-outline-hover")).toHaveCount(0);
}

for (const lang of ["en", "ru"] as const) {
  test(`${lang}: Save in the quick menu, then the continue indicator leaves only the new selection`, async ({ page }) => {
    await openGamePreview(page, lang);
    // As in the reported case: Save, then the continue indicator, without
    // touching the inspector.
    await clickDrawn(page, '[data-mock-quick-button="save"]', "game.quick.button.save");
    await clickDrawn(page, '[data-mock-el="game.dialogue.continue"]', "game.dialogue.continue");
    await moveAway(page);
    await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "game.dialogue.continue");
    await expect(page.getByTestId("visual-outline-reverse")).toHaveCount(0);

    // And when a Save field had lit it for sure.
    await lightSave(page);
    await clickDrawn(page, '[data-mock-el="game.dialogue.continue"]', "game.dialogue.continue");
    await moveAway(page);
    await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", "game.dialogue.continue");
    await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "game.dialogue.continue");
    await expect(page.getByTestId("visual-outline-reverse")).toHaveCount(0);
  });

  test(`${lang}: another screen clears the reverse highlight`, async ({ page }) => {
    const overlay = await openGamePreview(page, lang);
    await lightSave(page);
    await page.getByTestId("strip-card-pause").click();
    await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("src", /screen=pause/);
    await expect(overlay).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
    await moveAway(page);
    await expect(page.getByTestId("visual-outline-reverse")).toHaveCount(0);
    // Back on the game screen nothing is lit either.
    await page.getByTestId("strip-card-game").click();
    await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("src", /screen=game/);
    await expect(overlay).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
    await expect(page.getByTestId("visual-outline-reverse")).toHaveCount(0);
  });

  test(`${lang}: leaving the visual editor clears the reverse highlight`, async ({ page }) => {
    await openGamePreview(page, lang);
    await lightSave(page);
    await page.getByRole("button", { name: TEXT[lang].scenes, exact: true }).click();
    await expect(page.getByTestId("visual-overlay")).toHaveCount(0);
    await page.getByRole("button", { name: TEXT[lang].screens, exact: true }).click();
    const overlay = page.getByTestId("visual-overlay");
    await expect(overlay).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
    await moveAway(page);
    await expect(page.getByTestId("visual-outline-reverse")).toHaveCount(0);
  });
}
