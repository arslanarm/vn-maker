import { expect, test } from "@playwright/test";

test("screens.json loads in the mock, validation reports broken jukebox asset and clears after fix", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();

  const state = await page.evaluate(() => {
    const store = (window as unknown as {
      __VN_EDITOR_STORE__: {
        getState: () => {
          snapshot: { screens?: { jukebox?: { tracks?: Array<{ id: string; asset: string }> } } } | null;
          patchScreens: (patch: unknown) => void;
        };
      };
    }).__VN_EDITOR_STORE__;
    return {
      tracks: store.getState().snapshot?.screens?.jukebox?.tracks ?? [],
    };
  });
  expect(state.tracks.length).toBeGreaterThan(0);
  const originalAsset = state.tracks[0].asset;

  await page.evaluate(() => {
    const store = (window as unknown as {
      __VN_EDITOR_STORE__: {
        getState: () => {
          patchScreens: (patch: (screens: {
            jukebox?: { tracks?: Array<{ id: string; title: string; asset: string; loop?: boolean; requires_achievement?: string | null }> };
          }) => unknown) => void;
        };
      };
    }).__VN_EDITOR_STORE__;
    store.getState().patchScreens((screens) => ({
      ...screens,
      jukebox: {
        tracks: (screens.jukebox?.tracks ?? []).map((track, index) =>
          index === 0 ? { ...track, asset: "assets/audio/missing.ogg" } : track,
        ),
      },
    }));
  });

  await page.getByRole("button", { name: /Problems/ }).click();
  await expect(page.getByRole("heading", { name: "Problems" })).toBeVisible();
  const tabs = page.locator(".problems-tabs");
  await expect(tabs.getByRole("button", { name: /^Screens/ })).toContainText("1");
  const issue = page.locator(".issue-row", { hasText: "assets/audio/missing.ogg" });
  await expect(issue).toBeVisible();
  await expect(issue.locator(".issue-source")).toHaveText("Screens");
  // Clicking a screens issue is a no-op until the Content forms land.
  await issue.click();
  await expect(page.getByRole("heading", { name: "Problems" })).toBeVisible();

  await page.evaluate((asset) => {
    const store = (window as unknown as {
      __VN_EDITOR_STORE__: {
        getState: () => {
          patchScreens: (patch: (screens: {
            jukebox?: { tracks?: Array<{ id: string; title: string; asset: string; loop?: boolean; requires_achievement?: string | null }> };
          }) => unknown) => void;
        };
      };
    }).__VN_EDITOR_STORE__;
    store.getState().patchScreens((screens) => ({
      ...screens,
      jukebox: {
        tracks: (screens.jukebox?.tracks ?? []).map((track, index) =>
          index === 0 ? { ...track, asset } : track,
        ),
      },
    }));
  }, originalAsset);
  await expect(issue).toHaveCount(0);
  await expect(tabs.getByRole("button", { name: /^Screens/ })).toContainText("0");
});
