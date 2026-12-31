import { expect, test } from "@playwright/test";
import { openAllSettingsFor, themeAt } from "./design";
import { addStep, panel } from "./v2";

test("adds a blur/dim scene effect and an image insert and shows them in the settled preview", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  const player = page.frameLocator('iframe[data-testid="preview-frame"]');
  const bg = player.locator("#still-bg");
  await expect(page.locator('iframe[data-testid="preview-frame"]')).toHaveCount(1, { timeout: 15_000 });
  await expect(bg).toBeAttached({ timeout: 15_000 });

  // Add a scene_effect step and turn on blur + dim.
  await addStep(page, "scene_effect");
  const effectForm = panel(page).locator(".form");
  await effectForm.getByLabel("Apply Blur").check();
  await effectForm.locator('[data-issue-field="blur"]').fill("12");
  await expect(bg).toHaveAttribute("data-blur", "12", { timeout: 15_000 });
  await expect(bg).toHaveAttribute("style", /blur\(/);
  await effectForm.getByLabel("Apply Dim").check();
  await expect(bg).toHaveAttribute("data-dim", "0.25", { timeout: 15_000 });

  // Add an insert_show step, pick an image and give the insert an id.
  await addStep(page, "insert_show");
  await panel(page).locator('input[data-issue-field="insert"]').fill("mug");
  await panel(page).getByRole("button", { name: "Choose Insert image" }).click();
  const dialog = page.getByRole("dialog", { name: "Choose image" });
  await dialog.getByLabel("Search assets").fill("bg_hallway");
  await dialog.getByRole("option", { name: /bg_hallway\.png/ }).dblclick();
  await expect(dialog).toBeHidden();
  await expect.poll(() => page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    return store.getState().snapshot.project.scenes.rooftop.steps.some((s: any) => s.type === "insert_show" && s.insert === "mug");
  })).toBe(true);

  // The settled preview still has the effect and now shows the insert above the background.
  const insert = player.locator('#still-inserts [data-insert="mug"]');
  await expect(insert).toBeVisible({ timeout: 15_000 });
  await expect(insert.locator("img")).toHaveAttribute("src", /bg_hallway\.png/);
  await expect(bg).toHaveAttribute("data-blur", "12");

  // Insert style selector lists theme styles.
  const styleSelect = panel(page).locator('select[data-issue-field="style"]');
  await expect(styleSelect.locator("option")).toContainText(["default", "plain"]);

  // Insert transition is a patch: choosing a kind writes only `{kind}`, and
  // duration/easing inherit from theme.transitions.show until explicitly set.
  const transitionEditor = panel(page).locator(".insert-transition").first();
  const kind = transitionEditor.getByLabel("Transition kind");
  await expect(kind).toHaveValue("");
  await kind.selectOption("fade");
  await expect(kind).toHaveValue("fade");
  const transitionOf = () =>
    page.evaluate(() => {
      const store = (window as unknown as {
        __VN_EDITOR_STORE__: { getState: () => { snapshot: { project: { scenes: Record<string, { steps: Array<{ type: string; transition?: unknown }> }> } } } };
      }).__VN_EDITOR_STORE__;
      const steps = store.getState().snapshot.project.scenes.rooftop.steps;
      return steps.find((item) => item.type === "insert_show")?.transition ?? null;
    });
  await expect.poll(transitionOf).toEqual({ kind: "fade" });
  const duration = transitionEditor.getByLabel("Transition duration (ms)");
  await expect(duration).toHaveValue("");
  await expect(duration).toHaveAttribute("placeholder", "0");
  await expect(transitionEditor.getByTestId("transition-inherited")).toContainText("0 ms");
  await duration.fill("450");
  await expect.poll(transitionOf).toEqual({ kind: "fade", duration_ms: 450 });
  await transitionEditor.getByRole("button", { name: "Reset field to theme", exact: true }).click();
  await expect(duration).toHaveValue("");
  await expect.poll(transitionOf).toEqual({ kind: "fade" });

  // Add insert_hide; it appears in the add-step menu and the preview removes the insert.
  await addStep(page, "insert_hide");
  await panel(page).locator('input[data-issue-field="insert"]').fill("mug");
  await expect(player.locator('#still-inserts [data-insert="mug"]')).toHaveCount(0, { timeout: 15_000 });
});

test("theme tab edits font faces and insert styles", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();

  // Font role: choose a font, then a bold face with a licence (All settings,
  // the fonts' own fields).
  await page.evaluate(() =>
    window.dispatchEvent(new CustomEvent("vn-open-all-settings", { detail: { path: "fonts.dialogue.path", focus: true } })),
  );
  const all = page.getByTestId("v2-all-settings");
  await all.getByTestId("all-setting-fonts.dialogue.path").locator("select").selectOption("assets/fonts/LiberationSerif-Regular.ttf");
  await all.getByTestId("all-setting-fonts.dialogue.bold.path").locator("select").selectOption("assets/fonts/LiberationSerif-Regular.ttf");
  await all.getByTestId("all-setting-fonts.dialogue.bold.license").locator("select").selectOption("assets/fonts/LiberationSerif-LICENSE.txt");
  await expect.poll(() => themeAt(page, "fonts.dialogue.bold.license")).toBe("assets/fonts/LiberationSerif-LICENSE.txt");
  expect(await themeAt(page, "fonts.dialogue.path")).toBe("assets/fonts/LiberationSerif-Regular.ttf");
  await expect(all.getByTestId("all-setting-fonts.dialogue.bold.license").locator("select")).toHaveValue("assets/fonts/LiberationSerif-LICENSE.txt");

  // A player font choice can be added and gets the same face fields.
  const box = await openAllSettingsFor(page, "game.dialogue.box");
  await box.getByTestId("list-font-choices-add").click();
  await all.getByTestId("all-setting-fonts.player_choices[].path").locator("select").selectOption("assets/fonts/LiberationSerif-Regular.ttf");
  await expect.poll(() => themeAt(page, "fonts.player_choices")).toEqual([
    { id: "choice_1", label: "Choice 1", roles: ["dialogue", "name"], path: "assets/fonts/LiberationSerif-Regular.ttf", license: "assets/fonts/LiberationSerif-LICENSE.txt" },
  ]);
  await expect(all.getByTestId("all-setting-fonts.player_choices[].italic.path")).toBeVisible();

  // Insert styles: edit the default border and fill, add a new style, remove it.
  const insert = await openAllSettingsFor(page, "game.insert.default");
  const thickness = insert.getByTestId("all-setting-inserts.styles.*.border.color").getByLabel("Border thickness value");
  await thickness.fill("3");
  await thickness.press("Enter");
  await expect.poll(() => themeAt(page, "inserts.styles.default.border.width")).toBe(3);
  await insert.getByTestId("all-setting-inserts.styles.*.background").locator('input[type="color"]').fill("#112233");
  await expect.poll(() => themeAt(page, "inserts.styles.default.background")).toBe("#112233");
  await insert.getByTestId("list-insert-styles-add").click();
  const inspector = page.getByTestId("v2-inspector");
  await expect(inspector).toHaveAttribute("data-owner", "game.insert.style_1");
  await inspector.getByTestId("list-insert-styles").getByRole("button", { name: "Remove: Style 2" }).click();
  await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", "game.insert.default");
  expect(await themeAt(page, "inserts.styles.style_1")).toBeNull();
});

test("scene effect and insert validation issues jump to their fields", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await addStep(page, "scene_effect");
  const form = panel(page).locator(".form");
  await form.getByLabel("Apply Tint").check();
  await form.locator('input[data-issue-field="tint"]').fill("notacolor");
  await page.locator(".rail").getByRole("button", { name: /Problems/ }).click();
  await page.locator(".v2-problem-card", { hasText: "Scene tint colour" }).locator(".v2-repair").first().click();
  await expect
    .poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.issueField ?? ""))
    .toBe("tint");

  await page.getByRole("button", { name: /Scenes/ }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await addStep(page, "insert_show");
  await panel(page).locator('input[data-issue-field="insert"]').fill("Bad Id");
  await page.locator(".rail").getByRole("button", { name: /Problems/ }).click();
  await page.locator(".v2-problem-card", { hasText: "insert ID is invalid" }).locator(".v2-repair").first().click();
  await expect
    .poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.issueField ?? ""))
    .toBe("insert");
});
