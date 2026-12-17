import { expect, test, type Locator } from "@playwright/test";

async function expectProblemRowGeometry(row: Locator) {
  const badge = row.locator(".badge");
  const message = row.locator(".issue-message");
  const source = row.locator(".issue-source");
  const [badgeBox, messageBox, sourceBox] = await Promise.all([
    badge.boundingBox(),
    message.boundingBox(),
    source.boundingBox(),
  ]);
  expect(badgeBox).not.toBeNull();
  expect(messageBox).not.toBeNull();
  expect(sourceBox).not.toBeNull();
  expect(badgeBox!.width).toBeLessThan(messageBox!.width);
  expect(messageBox!.x).toBeGreaterThan(badgeBox!.x + badgeBox!.width - 1);
  expect(sourceBox!.x).toBeGreaterThan(messageBox!.x + messageBox!.width - 1);
  expect(Math.abs(messageBox!.y - badgeBox!.y)).toBeLessThan(12);
  expect(Math.abs(sourceBox!.y - badgeBox!.y)).toBeLessThan(12);
}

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
  const issue = page.locator(".issue-row", { hasText: "used by Screens is missing" });
  await expect(issue).toBeVisible();
  await expect(issue.locator(".issue-source")).toHaveText("Screens");
  await expectProblemRowGeometry(issue);

  const originalTheme = await page.evaluate(() => {
    const store = (window as unknown as {
      __VN_EDITOR_STORE__: {
        getState: () => {
          snapshot: { theme: Record<string, unknown> | null };
          updateTheme: (theme: Record<string, unknown>) => void;
        };
      };
    }).__VN_EDITOR_STORE__;
    const state = store.getState();
    const theme = state.snapshot.theme!;
    const dialogue = theme.dialogue as { box: Record<string, unknown> };
    state.updateTheme({
      ...theme,
      dialogue: {
        ...dialogue,
        box: { ...dialogue.box, image: "assets/images/missing_theme.png" },
      },
    });
    return theme;
  });
  const themeIssue = page.locator(".issue-row", { hasText: "theme image or sound is missing" });
  await expect(themeIssue).toBeVisible();
  await expect(themeIssue.locator(".issue-source")).toHaveText("Theme");
  await expectProblemRowGeometry(themeIssue);
  await page.evaluate((theme) => {
    const store = (window as unknown as {
      __VN_EDITOR_STORE__: {
        getState: () => { updateTheme: (theme: Record<string, unknown>) => void };
      };
    }).__VN_EDITOR_STORE__;
    store.getState().updateTheme(theme);
  }, originalTheme);
  await expect(themeIssue).toHaveCount(0);

  // Clicking a screens issue opens its element inspector and highlights the field.
  await issue.click();
  const inspector = page.getByTestId("v2-inspector");
  await expect(inspector).toBeVisible();
  await expect(inspector.locator('[data-setting-path="jukebox.tracks[].asset"].issue-focus')).toHaveCount(1);
  await expect(inspector.locator('[data-setting-path="jukebox.tracks[].asset"]')).toContainText("missing.ogg");
  await expect(page.locator(".screens-content")).toHaveCount(0);
  await page.getByRole("button", { name: /Problems/ }).click();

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
