import { expect, test } from "@playwright/test";

type ScreensState = {
  dirty: boolean;
  openPath: (path: string) => Promise<void>;
  getScreens: () => unknown;
};

test("screens content: edit help, add achievement with condition and jukebox track, save and reopen", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.getByRole("button", { name: "Content", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Screens content" })).toBeVisible();

  // Edit an existing help row.
  const helpRow = page.locator('[data-screens-field="help[0].rows[0]"]');
  const actionInput = helpRow.getByLabel("Action");
  await actionInput.fill("Advance dialogue (edited)");
  await helpRow.getByLabel("Keys").fill("Enter (edited)");

  // Add an achievement with a condition over project variables.
  await page.locator('[data-screens-add="achievements"]').click();
  const achievement = page.locator('[data-screens-field="achievements[3]"]');
  await expect(achievement).toBeVisible();
  const achId = achievement.locator('input[data-screens-id="achievements"]');
  await achId.fill("e2e_achievement");
  await achId.blur();
  await expect(achId).toHaveValue("e2e_achievement");
  await achievement.getByLabel("Title").fill("E2E Achievement");
  await achievement.getByLabel("Description").fill("Added by the Playwright test");
  await achievement.getByRole("button", { name: "+ Condition" }).click();
  const condition = achievement.locator('[data-screens-field="achievements[3].condition"] .condition-row');
  await expect(condition).toHaveCount(1);
  await condition.locator("select").first().selectOption("met_anna");
  await condition.getByRole("radio", { name: "yes" }).click();

  // Add a jukebox track with an audio asset.
  await page.locator('[data-screens-add="jukebox"]').click();
  const track = page.locator('[data-screens-field="jukebox.tracks[2]"]');
  await expect(track).toBeVisible();
  await track.getByLabel("Track title").fill("E2E Theme");
  await track.getByRole("button", { name: "Choose Audio asset" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "theme.ogg" }).click();
  await dialog.getByRole("button", { name: "Use selected" }).click();
  await expect(track).toContainText("theme.ogg");

  // Wait for validation to settle, then save.
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => ScreensState } })
          .__VN_EDITOR_STORE__;
        return store.getState().dirty;
      }),
    )
    .toBe(false);

  // Reopen the project from the mock store and check the data is unchanged.
  await page.evaluate(async () => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => ScreensState } })
      .__VN_EDITOR_STORE__;
    await store.getState().openPath("demo");
  });
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.getByRole("button", { name: "Content", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Screens content" })).toBeVisible();
  await expect(page.locator('[data-screens-field="help[0].rows[0]"]').getByLabel("Action")).toHaveValue(
    "Advance dialogue (edited)",
  );
  await expect(
    page.locator('[data-screens-field="achievements[3]"]').getByLabel("Title"),
  ).toHaveValue("E2E Achievement");
  await expect(
    page.locator('[data-screens-field="achievements[3]"]').locator('input[data-screens-id="achievements"]'),
  ).toHaveValue("e2e_achievement");
  await expect(
    page.locator('[data-screens-field="jukebox.tracks[2]"]').getByLabel("Track title"),
  ).toHaveValue("E2E Theme");
  await expect(page.locator('[data-screens-field="jukebox.tracks[2]"]')).toContainText("theme.ogg");

  // A screens issue click opens the Content form at that item.
  await page.evaluate(() => {
    const store = (window as unknown as {
      __VN_EDITOR_STORE__: { getState: () => { patchScreens: (fn: (s: unknown) => unknown) => void } };
    }).__VN_EDITOR_STORE__;
    store.getState().patchScreens((screens) => {
      const current = screens as {
        jukebox?: { tracks?: Array<{ id: string; title: string; asset: string; loop?: boolean; requires_achievement?: string | null }> };
      };
      return {
        ...current,
        jukebox: {
          tracks: (current.jukebox?.tracks ?? []).map((item, index) =>
            index === 2 ? { ...item, asset: "assets/audio/missing_e2e.ogg" } : item,
          ),
        },
      };
    });
  });
  await page.getByRole("button", { name: /Problems/ }).click();
  const issue = page.locator(".v2-problem-card", { hasText: "used by Screens is missing" }).locator(".v2-repair");
  await expect(issue).toBeVisible();
  await issue.click();
  const inspector = page.getByTestId("v2-inspector");
  await expect(inspector).toBeVisible();
  const assetRow = inspector.locator('[data-setting-path="jukebox.tracks[].asset"].issue-focus');
  await expect(assetRow).toHaveCount(1);
  await expect(assetRow).toContainText("missing_e2e.ogg");
  await expect(page.locator(".screens-content")).toHaveCount(0);
});

test("deleting a referenced achievement clears the jukebox requires_achievement", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.getByRole("button", { name: "Content", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Screens content" })).toBeVisible();

  const track = page.locator('[data-screens-field="jukebox.tracks[1]"]');
  const select = track.getByLabel("Requires achievement");
  await expect(select).toHaveValue("rooftop_talk");

  const achievement = page.locator('[data-screens-field="achievements[0]"]');
  await expect(achievement).toContainText("1 track will no longer need this achievement.");
  await achievement.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.getByTestId("confirm-dialog")).toContainText("1 track will no longer need this achievement.");
  await page.getByTestId("confirm-accept").click();
  await expect(page.locator('[data-screens-field="achievements[0]"]')).not.toContainText("rooftop_talk");
  await expect(select).toHaveValue("");

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const store = (window as unknown as {
          __VN_EDITOR_STORE__: { getState: () => { snapshot: { issues: Array<{ kind: string }> } } };
        }).__VN_EDITOR_STORE__;
        return store.getState().snapshot.issues.filter((issue) => issue.kind.startsWith("screens_")).length;
      }),
    )
    .toBe(0);
  await page.getByRole("button", { name: /Problems/ }).click();
  await expect(page.getByTestId("problems-empty")).toBeVisible();
});

test("emptying every screens collection and saving removes screens.json", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.getByRole("button", { name: "Content", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Screens content" })).toBeVisible();
  await page.evaluate(() => {
    const store = (window as unknown as {
      __VN_EDITOR_STORE__: {
        getState: () => {
          patchScreens: (patch: (screens: {
            splash?: unknown[];
            help?: unknown[];
            credits?: unknown[];
            achievements?: unknown[];
            jukebox?: { tracks?: unknown[] };
            extras_order?: string[];
          }) => unknown) => void;
        };
      };
    }).__VN_EDITOR_STORE__;
    store.getState().patchScreens((screens) => ({
      ...screens,
      splash: [],
      help: [],
      credits: [],
      achievements: [],
      jukebox: { tracks: [] },
      // extras_order alone is not content and must not keep the file.
      extras_order: ["jukebox", "achievements", "credits"],
    }));
  });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const store = (window as unknown as {
          __VN_EDITOR_STORE__: { getState: () => { dirty: boolean } };
        }).__VN_EDITOR_STORE__;
        return store.getState().dirty;
      }),
    )
    .toBe(false);
  expect(
    await page.evaluate(() =>
      (window as unknown as { __VN_MOCK_SAVED_SCREENS__?: () => unknown }).__VN_MOCK_SAVED_SCREENS__?.(),
    ),
  ).toBeNull();
});

test("Screens Content field issue shows a plain line with a closed Details fold", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.getByRole("button", { name: "Content", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Screens content" })).toBeVisible();
  const achievement = page.locator('[data-screens-field="achievements[0]"]');
  await achievement.getByLabel("Title").fill("");
  const issue = achievement.locator(".screens-issues > div").first();
  await expect(issue.locator(".screens-issue")).toBeVisible({ timeout: 5000 });
  await expect(issue.locator(".screens-issue")).not.toContainText("achievements[0]");
  const fold = issue.getByTestId("details-fold");
  await expect(fold).toBeVisible();
  await expect(fold).not.toHaveAttribute("open", "");
  await fold.locator("summary").click();
  await expect(fold.getByTestId("details-text")).toContainText("code: screens_invalid");
});
