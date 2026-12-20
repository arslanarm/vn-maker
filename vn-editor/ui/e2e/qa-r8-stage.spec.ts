import { expect, test, type Page } from "@playwright/test";

// Fixes from the QA walk `reports/qa-r8-stage` (task #nxnj7eyy). Each test
// names its finding.

type Store = { getState(): { sceneId: string } };

async function openDemo(page: Page, locale: "en" | "ru") {
  await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
  await page.goto("/");
  await page.getByRole("button", { name: locale === "ru" ? "Открыть демо-проект" : "Open demo project" }).click();
  await page.waitForFunction(() => Boolean((window as unknown as { __VN_EDITOR_STORE__?: Store }).__VN_EDITOR_STORE__?.getState().sceneId));
}

for (const locale of ["en", "ru"] as const) {
  test(`F2: Play from moment 2 starts on the stage the earlier moments built (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    await page.getByTestId("moment-1").click();
    await expect(page.getByTestId("moment-1")).toHaveClass(/active/);
    await page.getByRole("button", { name: locale === "ru" ? "Играть отсюда" : "Play from here" }).click();
    const player = page.frameLocator('iframe[src*="scene="]');
    // The player's own vn-core reports the stage it starts on: Rooftop's
    // background, Anna and the theme, not a black stage.
    await expect(player.getByTestId("mock-start-bg")).toHaveText("assets/images/bg_rooftop.png");
    await expect(player.getByTestId("mock-start-sprites")).toHaveText("anna");
    await expect(player.getByTestId("mock-start-music")).toHaveText("assets/audio/theme.ogg");
  });
}

type Steps = { getState(): { snapshot: { project: { scenes: Record<string, { steps: Array<{ type: string; hotspots?: unknown[] }> }> } } } };
const rooftopSteps = (page: Page) =>
  page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: Steps }).__VN_EDITOR_STORE__.getState().snapshot.project.scenes.rooftop.steps);

/** Rooftop as in the report: a zones moment (3) with two zones, zone 2 in
 * edit, added from the last moment, so the end choice (4) shares its index. */
async function zonesBeforeTheChoice(page: Page, locale: "en" | "ru") {
  await openDemo(page, locale);
  await page.getByTestId("moment-2").click();
  await page.locator(".v2-new-moment").click();
  await page.getByTestId("moment-add-type-hotspots").click();
  await expect.poll(async () => (await rooftopSteps(page)).at(-1)?.type).toBe("hotspots");
  const overlay = page.getByTestId("hotspot-edit-overlay");
  const area = (await overlay.boundingBox())!;
  for (const [x0, y0, x1, y1] of [[0.1, 0.15, 0.3, 0.4], [0.6, 0.2, 0.85, 0.5]]) {
    await page.getByTestId("hotspot-tool-rect").click();
    await page.mouse.move(area.x + area.width * x0, area.y + area.height * y0);
    await page.mouse.down();
    await page.mouse.move(area.x + area.width * x1, area.y + area.height * y1, { steps: 5 });
    await page.mouse.up();
  }
  await expect.poll(async () => (await rooftopSteps(page)).at(-1)?.hotspots?.length).toBe(2);
  await expect(page.getByTestId("hotspot-zone-1")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("moment-2")).toHaveClass(/active/);
}

for (const locale of ["en", "ru"] as const) {
  test(`F3: leaving the zones moment for the end choice ends the zone edit (${locale})`, async ({ page }) => {
    await zonesBeforeTheChoice(page, locale);
    await page.getByTestId("moment-3").click();
    await expect(page.getByTestId("moment-3")).toHaveClass(/active/);
    // The choice on the stage, no zone handles over it, not the zones panel.
    await expect(page.getByTestId("stage-destination-0")).toBeVisible();
    await expect(page.getByTestId("hotspot-edit-overlay")).toHaveCount(0);
    await expect(page.locator('[data-testid^="hotspot-zone-"]')).toHaveCount(0);
    await expect(page.locator("[data-hotspots]")).toHaveCount(0);
    const still = page.frameLocator('iframe[data-testid="preview-frame"]');
    await expect(still.locator("#still-choices div").first()).toBeVisible();
    // Back on the zones moment: its zones are editable again.
    await page.getByTestId("moment-2").click();
    await expect(page.getByTestId("hotspot-edit-overlay")).toBeVisible();
    await expect(page.locator("[data-hotspots]")).toHaveCount(1);
  });

  test(`F3: leaving the zones moment for another scene shows that scene's still (${locale})`, async ({ page }) => {
    await zonesBeforeTheChoice(page, locale);
    await page.getByRole("button", { name: "Talking with Anna" }).first().click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState().sceneId)).toBe("talk");
    await expect(page.getByTestId("hotspot-edit-overlay")).toHaveCount(0);
    const frame = page.locator('iframe[data-testid="preview-frame"]');
    await expect(frame).toHaveAttribute("data-still-settled", "1");
    await expect(page.frameLocator('iframe[data-testid="preview-frame"]').locator("#still-scene")).toHaveAttribute("data-scene", "talk");
    // The same still as from any other moment: it opens on Rooftop's stage.
    await expect(page.getByTestId("preview-assumed")).toContainText("Rooftop");
  });
}

for (const locale of ["en", "ru"] as const) {
  test(`#f7na4bzp: Play from moment 1 of a scene with a lead-in starts on the stage its still shows (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    await page.getByRole("button", { name: "Talking with Anna" }).first().click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState().sceneId)).toBe("talk");
    // The still says it opens on Rooftop's stage...
    await expect(page.getByTestId("preview-assumed")).toContainText("Rooftop");
    await expect(page.getByTestId("moment-0")).toHaveClass(/active/);
    await page.getByRole("button", { name: locale === "ru" ? "Играть отсюда" : "Play from here" }).click();
    // ...and play starts there: Rooftop's background, then the scene's own steps.
    const player = page.frameLocator('iframe[src*="scene="]');
    await expect(player.getByTestId("mock-start-bg")).toHaveText("assets/images/bg_rooftop.png");
  });

  test(`#f7na4bzp: Play from a scene without a lead-in starts as before (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    // Rooftop is the start scene: moment 1 plays from a clean stage, no start stage reported.
    await page.getByRole("button", { name: locale === "ru" ? "Играть отсюда" : "Play from here" }).click();
    const frame = page.locator('iframe[src*="scene="]');
    await expect(frame).toHaveAttribute("src", /scene=rooftop/);
    expect(await frame.getAttribute("src")).not.toContain("bg=");
  });
}
