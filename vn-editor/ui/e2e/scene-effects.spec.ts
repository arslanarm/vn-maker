import { expect, test } from "@playwright/test";

test("adds a blur/dim scene effect and an image insert and shows them in the settled preview", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  const player = page.frameLocator('iframe[data-testid="preview-frame"]');
  const bg = player.locator("#still-bg");
  await expect(page.locator('iframe[data-testid="preview-frame"]')).toHaveCount(1, { timeout: 15_000 });
  await expect(bg).toBeAttached({ timeout: 15_000 });

  // Add a scene_effect step and turn on blur + dim.
  await page.locator(".add-step select").selectOption("scene_effect");
  await page.getByRole("button", { name: "Add step" }).click();
  const effectForm = page.locator(".inspector .form");
  await effectForm.getByLabel("Apply Blur").check();
  await effectForm.locator('[data-issue-field="blur"]').fill("12");
  await expect(bg).toHaveAttribute("data-blur", "12", { timeout: 15_000 });
  await expect(bg).toHaveAttribute("style", /blur\(/);
  await effectForm.getByLabel("Apply Dim").check();
  await expect(bg).toHaveAttribute("data-dim", "0.25", { timeout: 15_000 });

  // Add an insert_show step, pick an image and give the insert an id.
  await page.locator(".add-step select").selectOption("insert_show");
  await page.getByRole("button", { name: "Add step" }).click();
  await page.locator('.inspector input[data-issue-field="insert"]').fill("mug");
  await page.getByRole("button", { name: "Choose Insert image" }).click();
  const dialog = page.getByRole("dialog", { name: "Choose image" });
  await dialog.getByLabel("Search assets").fill("bg_hallway");
  await dialog.getByRole("option", { name: /bg_hallway\.png/ }).dblclick();
  await expect(dialog).toBeHidden();
  await expect(page.locator(".steps")).toContainText("mug");

  // The settled preview still has the effect and now shows the insert above the background.
  const insert = player.locator('#still-inserts [data-insert="mug"]');
  await expect(insert).toBeVisible({ timeout: 15_000 });
  await expect(insert.locator("img")).toHaveAttribute("src", /bg_hallway\.png/);
  await expect(bg).toHaveAttribute("data-blur", "12");

  // Insert style selector lists theme styles.
  const styleSelect = page.locator('.inspector select[data-issue-field="style"]');
  await expect(styleSelect.locator("option")).toContainText(["default", "plain"]);

  // Insert transition is a patch: choosing a kind writes only `{kind}`, and
  // duration/easing inherit from theme.transitions.show until explicitly set.
  const transitionEditor = page.locator(".inspector .insert-transition").first();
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
  await page.locator(".add-step select").selectOption("insert_hide");
  await page.getByRole("button", { name: "Add step" }).click();
  await page.locator('.inspector input[data-issue-field="insert"]').fill("mug");
  await expect(player.locator('#still-inserts [data-insert="mug"]')).toHaveCount(0, { timeout: 15_000 });
});

test("theme tab edits font faces and insert styles", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.getByTestId("open-legacy-fields").click();

  // Font role: choose a font, then add a bold face with a licence.
  const dialogue = page.locator('[data-theme-path="fonts.dialogue"]');
  await dialogue.locator('select[aria-label="Dialogue — Font file"]').selectOption("assets/fonts/LiberationSerif-Regular.ttf");
  await expect(dialogue.locator('[data-theme-path="fonts.dialogue.bold"]')).toBeVisible();
  await dialogue.locator('select[aria-label="Bold face — Font file"]').selectOption("assets/fonts/LiberationSerif-Regular.ttf");
  await dialogue.locator('select[aria-label="Bold face — Licence file"]').selectOption("assets/fonts/LiberationSerif-LICENSE.txt");
  await expect(dialogue.locator('select[aria-label="Bold face — Licence file"]')).toHaveValue("assets/fonts/LiberationSerif-LICENSE.txt");

  // Player font choice can be added and gets the same face editors.
  await page.getByRole("button", { name: "+ Player choice" }).click();
  const choice = page.locator('[data-theme-path="fonts.player_choices.0"]');
  await expect(choice).toBeVisible();
  await choice.locator('select[aria-label="choice_1 — Font file"]').selectOption("assets/fonts/LiberationSerif-Regular.ttf");
  await expect(choice.locator('[data-theme-path="fonts.player_choices.0.italic"]')).toBeVisible();

  // Insert styles: edit default border/fill, add a new style, and remove it.
  const defaultStyle = page.locator('[data-insert-style="default"]');
  await defaultStyle.scrollIntoViewIfNeeded();
  await defaultStyle.getByLabel("Border width").fill("3");
  await expect(defaultStyle.getByLabel("Border width")).toHaveValue("3");
  await defaultStyle.getByLabel("Fill colour").first().fill("#112233");
  await expect(defaultStyle.getByLabel("Fill colour").first()).toHaveValue("#112233");
  await page.getByRole("button", { name: "+ Insert style" }).click();
  await expect(page.locator('[data-insert-style="style_1"]')).toBeVisible();
  await page.locator('[data-insert-style="style_1"]').getByRole("button", { name: "Remove" }).click();
  await expect(page.locator('[data-insert-style="style_1"]')).toHaveCount(0);
});

test("scene effect and insert validation issues jump to their fields", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await page.locator(".add-step select").selectOption("scene_effect");
  await page.getByRole("button", { name: "Add step" }).click();
  const form = page.locator(".inspector .form");
  await form.getByLabel("Apply Tint").check();
  await form.locator('input[data-issue-field="tint"]').fill("notacolor");
  await page.locator(".rail").getByRole("button", { name: /Problems/ }).click();
  await page.locator(".v2-problem-card", { hasText: "Scene tint colour" }).locator(".v2-repair").first().click();
  await expect
    .poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.issueField ?? ""))
    .toBe("tint");

  await page.getByRole("button", { name: /Scenes/ }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await page.locator(".add-step select").selectOption("insert_show");
  await page.getByRole("button", { name: "Add step" }).click();
  await page.locator('.inspector input[data-issue-field="insert"]').fill("Bad Id");
  await page.locator(".rail").getByRole("button", { name: /Problems/ }).click();
  await page.locator(".v2-problem-card", { hasText: "insert ID is invalid" }).locator(".v2-repair").first().click();
  await expect
    .poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.issueField ?? ""))
    .toBe("insert");
});
