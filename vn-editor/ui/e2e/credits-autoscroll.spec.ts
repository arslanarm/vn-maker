import { expect, test, type Page } from "@playwright/test";

const creditsTheme = (page: Page) =>
  page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    const credits = store.getState().snapshot.theme?.extras?.credits ?? {};
    return { on: credits.auto_scroll === true, speed: credits.scroll_speed };
  });

async function selectCredits(page: Page) {
  await page.getByTestId("strip-card-extras").click();
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    store.getState().setVisualSelectedId("extras.credits.main");
  });
  await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", "extras.credits.main");
}

for (const locale of ["en", "ru"] as const) {
  test(`Credits scroll by themselves only after the switch is on (${locale})`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem("vn-editor-locale", value), locale);
    await page.goto("/");
    await page.getByRole("button", { name: locale === "ru" ? "Открыть демо-проект" : "Open demo project" }).click();
    await page.getByRole("button", { name: locale === "ru" ? "Экраны" : "Screens", exact: true }).click();
    await selectCredits(page);

    // The stage opens the Credits tab of the Extras screen.
    const frame = page.locator('iframe[title="player-preview"]');
    await expect(frame).toHaveAttribute("src", /screen=extras&tab=credits/);

    const inspector = page.getByTestId("v2-inspector");
    const toggle = inspector.getByTestId("inspector-setting-extras.credits.auto_scroll");
    const speed = inspector.getByTestId("inspector-setting-extras.credits.scroll_speed");
    await expect(toggle).toContainText(locale === "ru" ? "Прокручивать автоматически" : "Scroll automatically");
    await expect(toggle.getByRole("switch")).toHaveAttribute("aria-checked", "false");
    await expect(speed).toHaveCount(0);
    expect((await creditsTheme(page)).on).toBe(false);

    await toggle.getByRole("switch").click();
    await expect(speed).toBeVisible();
    await expect.poll(() => creditsTheme(page)).toMatchObject({ on: true });
    const value = speed.locator('input[type="number"]');
    await expect(value).toBeEnabled();
    await value.fill("90");
    await value.press("Enter");
    await expect.poll(() => creditsTheme(page)).toEqual({ on: true, speed: 90 });

    // Search finds both while the switch is on, and only the switch while off.
    await page.getByTestId("open-all-settings").click();
    await page.getByTestId("all-settings-search").fill(locale === "ru" ? "прокрут" : "scroll");
    const all = page.getByTestId("v2-all-settings");
    const allToggle = all.getByTestId("all-setting-extras.credits.auto_scroll");
    const allSpeed = all.getByTestId("all-setting-extras.credits.scroll_speed");
    await expect(allToggle).toBeVisible();
    await expect(allSpeed).toBeVisible();
    await expect(allSpeed).not.toHaveClass(/v2-inactive/);
    await allToggle.getByRole("switch").click();
    await expect(allSpeed).toHaveCount(0);
    await expect(allToggle).toBeVisible();
    await expect.poll(async () => (await creditsTheme(page)).on).toBe(false);
  });
}
