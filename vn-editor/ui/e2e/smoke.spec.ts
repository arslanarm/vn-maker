import { expect, test } from "@playwright/test";

test("open the demo, see scenes, save", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Make a visual novel" })).toBeVisible();
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  await expect(page.locator(".scene-list").getByRole("button", { name: /Rooftop/ })).toBeVisible();
  await expect(page.locator(".scene-list").getByRole("button", { name: /Hallway/ })).toBeVisible();

  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  const title = page.getByLabel("Scene title");
  await expect(title).toHaveValue("Rooftop");

  const save = page.getByRole("button", { name: "Save", exact: true });
  await expect(save).toBeDisabled();
  await page.keyboard.press("Control+s");
  await expect(save).toBeDisabled();

  await title.fill("Rooftop revised");
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.locator(".notice[role=\"status\"]")).toContainText("Saved");
  await expect(save).toBeDisabled();
});

test("loads without HTTP 4xx", async ({ page }) => {
  const failures: string[] = [];
  page.on("response", (response) => {
    if (response.status() >= 400) {
      failures.push(`${response.status()} ${response.url()}`);
    }
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Make a visual novel" })).toBeVisible();
  expect(failures).toEqual([]);
});

test("command errors are readable, not [object Object]", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  await page.evaluate(() => {
    const store = (
      window as unknown as {
        __VN_EDITOR_STORE__: {
          getState(): {
            snapshot: {
              project: { meta: Record<string, unknown> };
            };
          };
          setState(value: Record<string, unknown>): void;
        };
      }
    ).__VN_EDITOR_STORE__;
    const state = store.getState();
    store.setState({
      snapshot: {
        ...state.snapshot,
        project: {
          ...state.snapshot.project,
          meta: { ...state.snapshot.project.meta, start_scene: "missing" },
        },
      },
      sceneId: "missing",
      dirty: false,
    });
  });
  await page.getByRole("button", { name: "Play from here" }).click();
  const status = page.locator(".error[role=\"status\"]");
  await expect(status).toContainText(/preview couldn’t start/i);
  await expect(status).toContainText(/Open Project → Start scene/);
  await expect(status).not.toContainText("[object Object]");
});

test("font import merges multiple licence files", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByRole("menuitem", { name: "Import files…", exact: true }).click();
  const modal = page.getByRole("dialog", { name: "Import assets" });
  await modal.getByRole("radio", { name: "Font" }).click();
  await page.getByLabel("Files", { exact: true }).setInputFiles({
    name: "game.otf",
    mimeType: "font/otf",
    buffer: Buffer.from([1, 2, 3]),
  });
  await page.getByLabel("Licence files").setInputFiles([
    { name: "OFL.txt", mimeType: "text/plain", buffer: Buffer.from("ofl body") },
    { name: "NOTICE.md", mimeType: "text/markdown", buffer: Buffer.from("notice body") },
  ]);
  await modal.getByRole("button", { name: "Import", exact: true }).click();
  await expect(modal.getByText(/licences 2/)).toBeVisible();
  await expect(page.locator(".asset-card", { hasText: "game_LICENSE.txt" })).toHaveCount(0);
  const merged = await page.evaluate(() =>
    (
      window as unknown as {
        __VN_MOCK_ASSET_TEXT__?: (path: string) => string | null;
      }
    ).__VN_MOCK_ASSET_TEXT__?.("assets/fonts/game_LICENSE.txt"),
  );
  expect(merged).toContain("==== OFL.txt ====");
  expect(merged).toContain("==== NOTICE.md ====");
});

test("scene editor: edit a line, add a choice option, delete a step, flag and save", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();

  // Add a dialogue line and edit its text.
  await page.getByRole("button", { name: "Add step" }).click();
  const text = page.getByLabel("Text");
  await text.fill("An edited line");
  await expect(text).toHaveValue("An edited line");

  // Add a choice option (the demo rooftop already ends with a choice).
  const optionButtons = page.getByRole("button", { name: "+ Option" });
  await optionButtons.first().click();
  await expect(page.getByText("Option 3", { exact: true })).toBeVisible();

  // Delete the added step via its list button.
  await page.locator('.step-buttons button[title="Delete"]').last().click();

  // A new scene is unreachable, so Problems must update after debounce.
  await page.getByRole("button", { name: "+ Scene" }).click();
  await page.getByRole("button", { name: /Problems/ }).click();
  await expect(page.getByText(/be reached from the start/i)).toBeVisible();

  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".notice[role=\"status\"]")).toContainText("Saved");
});

test("theme search and slider update the live preview", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.getByTestId("open-legacy-fields").click();
  const search = page.getByLabel("Search theme settings");
  await search.fill("opacity");
  await expect(page.getByText("Window title", { exact: true })).toBeHidden();
  const opacity = page.locator(
    '[data-theme-path="dialogue.box"] input[type="range"]',
  );
  await expect(opacity).toBeVisible();
  await opacity.evaluate((element: HTMLInputElement) => {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    setter?.call(element, "0.5");
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect(
    page.locator('[data-theme-path="dialogue.box"] input[type="number"]').first(),
  ).toHaveValue("0.5");
  await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute(
    "src",
    /screen=title/,
  );
  await search.fill("");
  await expect(page.getByText("Window title", { exact: true })).toBeVisible();
});

test("theme tab and mock preview bridge: ended, stuck and error", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.getByTestId("open-legacy-fields").click();
  await expect(page.getByRole("heading", { name: "Theme" })).toBeVisible();
  const color = page.locator('.theme-forms input[type="color"]').first();
  await color.fill("#ff0000");
  await expect(page.locator('iframe[title="player-preview"]')).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".notice[role=\"status\"]")).toContainText("Saved");

  await page.getByRole("button", { name: "Play from here" }).click();
  await expect(page.getByRole("dialog", { name: "Mock preview" })).toBeVisible();
  await expect(page.locator('iframe[title="Mock player"]')).toHaveAttribute(
    "src",
    /\/mock-player\/index\.html\?scene=/,
  );
  const player = page.frameLocator('iframe[title="Mock player"]');
  await expect(player.getByText(/Scene:/)).toBeVisible();
  await player.getByRole("button", { name: "Play to end" }).click();
  await expect(page.getByRole("heading", { name: "The End" })).toBeVisible();
  await player.getByRole("button", { name: "Force stuck" }).click();
  await player.getByRole("button", { name: "No audio" }).click();
  await page.getByRole("button", { name: "Open Problems" }).click();
  await expect(page.getByText(/got stuck in scene/i)).toBeVisible();
  await expect(page.getByText(/no OGG decoder/i)).toBeVisible();
  await player.getByRole("button", { name: "Unknown scene" }).click();
  await expect(page.getByRole("alert")).toContainText(/preview couldn’t start/i);
  await expect(page.getByRole("alert")).toContainText(/start scene/i);
  await page.getByRole("button", { name: "Close preview" }).click();
  // ProblemsPanel includes the separate runtimeIssues list.
  await expect(page.getByText(/got stuck in scene/i)).toBeVisible();
  await expect(page.getByText(/no OGG decoder/i)).toBeVisible();
});
