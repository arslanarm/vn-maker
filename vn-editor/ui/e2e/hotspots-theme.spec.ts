import { expect, test } from "@playwright/test";

test("caption default style has no frame until explicitly added; theme group exposes hotspot/caption fields", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Theme", exact: true }).click();
  const section = page.locator("details.theme-section", { hasText: "Hotspots & captions" });
  await expect(section).toBeVisible();
  const extras = page.getByTestId("hotspot-theme-extras");
  await extras.getByRole("button", { name: "+ Default caption style" }).click();
  const frame = await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { snapshot: { theme: any } } } }).__VN_EDITOR_STORE__;
    return store.getState().snapshot.theme?.captions?.styles?.default?.frame ?? null;
  });
  expect(frame).toBeNull();
  await expect(extras.getByRole("button", { name: "Add caption frame" })).toBeVisible();
  await extras.getByRole("button", { name: "Add caption frame" }).click();
  await expect(extras.getByLabel("Caption frame image")).toBeVisible();
  // Generic fields from hotspots.* are present in this group.
  await extras.getByLabel("Toggle left navigation arrow").click();
  await expect(section.locator("input, select")).not.toHaveCount(0);
  await section.scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  await section.screenshot({ path: "/home/plony/.swarm/swarm-data/worktrees/urany9dj/dev-ui/screenshots/theme-hotspots-generic.png" });
});
