import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { saveAndWait } from "./preview";
import { openAllSettingsFor, searchAllSettings, themeAt } from "./design";
import { addStep, lineField, panel, selectStepByText, showMoments } from "./v2";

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
  await saveAndWait(page, () => save.click());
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
    buffer: readFileSync(fileURLToPath(new URL("../../../examples/demo/assets/fonts/LiberationSerif-Regular.ttf", import.meta.url))),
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

  // Add a dialogue line and edit its text on the stage.
  const beforeSteps = await page.evaluate(() => {
    const state = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    return state.snapshot.project.scenes.rooftop.steps.length as number;
  });
  await addStep(page, "line");
  await expect.poll(async () => page.evaluate(() => {
    const state = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    return state.snapshot.project.scenes.rooftop.steps.length as number;
  })).toBe(beforeSteps + 1);
  const text = await lineField(page);
  await text.fill("An edited line");
  await expect(text).toHaveText("An edited line");

  // Add a choice option (the demo rooftop already ends with a choice).
  await showMoments(page);
  await page.getByTestId("moment-ending").click();
  await panel(page).getByTestId("stage-add-answer").click();
  await expect(panel(page).getByLabel("Answer 3")).toBeVisible();

  // Delete the added step from its panel.
  await selectStepByText(page, "An edited line");
  await panel(page).getByRole("button", { name: "Remove line" }).click();
  await expect.poll(async () => page.evaluate(() => {
    const state = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    return state.snapshot.project.scenes.rooftop.steps.length as number;
  })).toBe(beforeSteps);

  // A new scene is unreachable, so Problems must update after debounce.
  await page.getByRole("button", { name: "+ Scene" }).click();
  await page.getByRole("button", { name: /Problems/ }).click();
  await expect(page.getByText(/be reached from the start/i)).toBeVisible();

  await saveAndWait(page, () => page.getByRole("button", { name: "Save", exact: true }).click());
});

test("theme search and slider update the live preview", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  // v2: All settings search; a cleared search shows every setting again.
  const all = await searchAllSettings(page, "opacity");
  const search = all.getByTestId("all-settings-search");
  await expect(all.getByTestId("all-setting-screen.window_title")).toBeHidden();
  const row = all.getByTestId("all-setting-dialogue.box.opacity");
  const opacity = row.locator('input[type="range"]');
  await expect(opacity).toBeVisible();
  const frame = page.locator('iframe[title="player-preview"]');
  const before = await frame.getAttribute("src");
  await opacity.evaluate((element: HTMLInputElement) => {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    // "See-through" shows 50 % for a stored opacity of 0.5.
    setter?.call(element, "50");
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect(row.locator('input[type="number"]').first()).toHaveValue("50");
  await expect.poll(() => themeAt(page, "dialogue.box.opacity")).toBe(0.5);
  await expect(frame).not.toHaveAttribute("src", before ?? "");
  await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute(
    "src",
    /screen=title/,
  );
  await search.fill("Window title");
  await expect(all.getByTestId("all-setting-screen.window_title")).toBeVisible();
});

test("theme tab and mock preview bridge: ended, stuck and error", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await expect(page.getByTestId("v2-empty-design")).toBeVisible();
  const all = await openAllSettingsFor(page, "title.background");
  await all.getByTestId("all-setting-title.background_color").locator('input[type="color"]').fill("#ff0000");
  await expect.poll(() => themeAt(page, "title.background_color")).toBe("#ff0000");
  await expect(page.locator('iframe[title="player-preview"]')).toBeVisible();
  await saveAndWait(page, () => page.getByRole("button", { name: "Save", exact: true }).click());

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
