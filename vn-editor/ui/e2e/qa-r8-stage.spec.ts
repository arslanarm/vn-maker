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
