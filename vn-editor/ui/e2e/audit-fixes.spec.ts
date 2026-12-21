import { expect, test, type Page } from "@playwright/test";
import { panel, selectStep } from "./v2";

async function openDemo(page: Page, lang: "en" | "ru" = "en") {
  await page.goto("/");
  if (lang === "ru") {
    await page.getByTestId("language-switch").selectOption("ru");
  }
  await page.getByRole("button", { name: lang === "ru" ? "Открыть демо-проект" : "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: lang === "ru" ? "Сцены" : "Scenes", exact: true })).toBeVisible();
}

async function pickExpressionImage(page: Page, file: string, lang: "en" | "ru" = "en") {
  const row = page.locator(".add-expression");
  await row.getByRole("button", { name: lang === "ru" ? /Выбрать/ : /Choose/ }).first().click();
  const dialog = page.getByRole("dialog").last();
  await dialog.getByText(file, { exact: true }).click();
  await dialog.getByRole("button", { name: lang === "ru" ? "Выбрать" : "Use selected", exact: true }).click();
}

async function addExpression(page: Page, name: string, file: string) {
  await page.getByTestId("add-expression-toggle").click();
  const row = page.locator(".add-expression");
  await row.getByLabel("New expression name").fill(name);
  await pickExpressionImage(page, file);
  await row.getByRole("button", { name: "Add expression" }).click();
}

test("A-19: Cyrillic expression names get distinct ids and never overwrite each other", async ({ page }) => {
  await openDemo(page);
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.getByRole("button", { name: "Characters", exact: true }).click();
  await addExpression(page, "Радость", "anna_smile.png");
  await addExpression(page, "Грусть", "anna_neutral.png");
  const anna = await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    return store.getState().snapshot.project.characters.anna;
  });
  expect(anna.expressions.radost).toContain("anna_smile.png");
  expect(anna.expressions.grust).toContain("anna_neutral.png");
  expect(Object.keys(anna.expressions)).toHaveLength(4);
  expect(anna.expressions.character).toBeUndefined();
  await page.getByTestId("emotion-radost").click();
  await expect(page.getByLabel("Expression name radost")).toBeVisible();
  await page.getByTestId("emotion-grust").click();
  await expect(page.getByLabel("Expression name grust")).toBeVisible();
});

test("A-20: renaming a used asset rewrites references and says what cannot be undone", async ({ page }) => {
  await openDemo(page);
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.getByRole("button", { name: "Backgrounds", exact: true }).click();
  const card = page.locator(".asset-card").filter({ hasText: "bg rooftop" }).first();
  await card.locator(".asset-card-pick").click();
  const detail = page.getByTestId("library-detail");
  await detail.getByRole("button", { name: "Rename" }).click();
  await detail.locator(".library-detail-rename input").fill("bg_rooftop_renamed.png");
  await detail.getByRole("button", { name: "OK", exact: true }).click();
  await expect(page.locator(".notice[role=\"status\"]")).toContainText("Now called “bg_rooftop_renamed.png”");
  await expect(page.locator(".notice[role=\"status\"]")).toContainText("Can’t undo, but you can rename it back");
  await expect(page.locator(".asset-card").filter({ hasText: "bg rooftop renamed" })).toBeVisible();
  const state = await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    const snapshot = store.getState().snapshot;
    return {
      assets: snapshot.assets.map((asset: { path: string }) => asset.path) as string[],
      sceneAsset: snapshot.project.scenes.rooftop.steps[0].asset as string,
      themeBackground: (snapshot.theme as { title?: { background?: string } }).title?.background,
      issues: snapshot.issues as Array<{ kind: string; message: string }>,
    };
  });
  expect(state.assets).toContain("assets/images/bg_rooftop_renamed.png");
  expect(state.assets).not.toContain("assets/images/bg_rooftop.png");
  expect(state.sceneAsset).toBe("assets/images/bg_rooftop_renamed.png");
  expect(state.themeBackground).toBe("assets/images/bg_rooftop_renamed.png");
  await expect.poll(() => page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    return store.getState().snapshot.issues.length;
  })).toBe(0);
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
});

test("A-21: a file dropped on Scenes beside the stage goes to the shelf instead of being lost (#ns9fqdp9)", async ({ page }) => {
  await openDemo(page);
  await page.evaluate(() => {
    const bytes = Uint8Array.from(
      atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nQAAAABJRU5ErkJggg=="),
      (char) => char.charCodeAt(0),
    );
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes], "dropped_scene.png", { type: "image/png" }));
    window.dispatchEvent(new DragEvent("dragover", { dataTransfer: transfer, bubbles: true, cancelable: true }));
    window.dispatchEvent(new DragEvent("drop", { dataTransfer: transfer, bubbles: true, cancelable: true }));
  });
  // The same import as the shelf's own Import: no detour through the Library.
  await expect(page.getByTestId("stage-note")).toContainText("Added 1 file — it's on the shelf");
  await expect(page.getByRole("dialog", { name: "Import assets" })).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().snapshot.assets.some((asset: { path: string }) => asset.path === "assets/images/dropped_scene.png"))).toBe(true);
  await expect(page.getByTestId("library-screen")).toHaveCount(0);
});

test("A-22: removing a used expression asks, lists where it is used, and refuses while in use", async ({ page }) => {
  await openDemo(page);
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.getByRole("button", { name: "Characters", exact: true }).click();
  await page.getByTestId("emotion-smile").click();
  await page.locator(".expressions .expression-card").getByRole("button", { name: "Remove", exact: true }).click();
  const dialog = page.getByTestId("expression-remove-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(/used/i);
  await expect(dialog).toContainText(/1 reference/i);
  await expect(dialog).toContainText(/talk/i);
  await expect(page.getByTestId("expression-remove-confirm")).toHaveCount(0);
  await page.getByTestId("expression-remove-close").click();
  await expect(page.getByTestId("emotion-smile")).toHaveCount(1);
});

test("A-22: removing an unused expression still confirms before removing", async ({ page }) => {
  await openDemo(page);
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.getByRole("button", { name: "Characters", exact: true }).click();
  await addExpression(page, "temporary", "anna_smile.png");
  const row = page.locator(".expressions .expression-card");
  await expect(page.locator('input[value="temporary"]')).toBeVisible();
  await row.getByRole("button", { name: "Remove", exact: true }).click();
  const dialog = page.getByTestId("expression-remove-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(/not used/i);
  await page.getByTestId("expression-remove-confirm").click();
  await expect(page.locator('input[value="temporary"]')).toHaveCount(0);
});

test("A-43: Russian Content has no untranslated Splash", async ({ page }) => {
  await openDemo(page, "ru");
  await page.getByRole("button", { name: "Экраны", exact: true }).click();
  await page.locator(".view-toggle button").filter({ hasText: "Содержимое" }).click();
  const content = page.locator(".theme-content-column");
  await expect(content).toBeVisible();
  await expect(content).not.toContainText("Splash");
  await expect(content).toContainText("Заставка");
});

test("A-45: VN-Maker on Russian style cards is not broken across lines", async ({ page }) => {
  await openDemo(page, "ru");
  await page.getByRole("button", { name: "Экраны", exact: true }).click();
  await page.getByRole("button", { name: "Стили", exact: true }).click();
  await expect(page.getByTestId("style-card-paper").locator(".style-card-thumb")).toBeVisible();
  // The card's picture has no English sample words (#cy9e4fyb).
  await expect(page.getByTestId("style-card-paper").locator(".style-card-thumb")).not.toContainText("The day begins");
  await expect(page.getByTestId("style-card-paper").locator(".style-card-meta")).toHaveCount(0);
});

test("ru: asset rename rewrite and expression usage texts are translated", async ({ page }) => {
  await openDemo(page, "ru");
  await page.getByRole("button", { name: "Библиотека", exact: true }).click();
  await page.getByRole("button", { name: "Персонажи", exact: true }).click();
  await page.getByTestId("emotion-smile").click();
  await page.locator(".expressions .expression-card").getByRole("button", { name: "Убрать", exact: true }).click();
  const dialog = page.getByTestId("expression-remove-dialog");
  await expect(dialog).toContainText("используется в истории");
  await expect(dialog).toContainText("1 ссылка");
  await dialog.getByTestId("expression-remove-close").click();
  await page.getByRole("button", { name: "Фоны", exact: true }).click();
  const card = page.locator(".asset-card").filter({ hasText: "bg rooftop" }).first();
  await card.locator(".asset-card-pick").click();
  const detail = page.getByTestId("library-detail");
  await detail.getByRole("button", { name: "Переименовать" }).click();
  await detail.locator(".library-detail-rename input").fill("bg_rooftop_renamed.png");
  await detail.getByRole("button", { name: "ОК", exact: true }).click();
  const notice = page.locator(".notice[role=\"status\"]");
  await expect(notice).toContainText("Теперь файл называется");
  await expect(notice).toContainText("Отменить нельзя, но можно переименовать обратно");
  await expect(notice).not.toContainText("title.background");
});

test("v8 Show step: Y and Size edit without rewriting x/Position and survive save → reopen", async ({ page }) => {
  await openDemo(page);
  await selectStep(page, 2); // Rooftop: background, music, show
  const y = panel(page).getByLabel("Vertical position (0..3)", { exact: true });
  const size = panel(page).getByLabel("Size (10–400%)", { exact: true });
  const position = panel(page).locator('select[data-issue-field="position"]');
  await expect(y).toBeVisible();
  await expect(size).toBeVisible();
  await expect(position).toHaveValue("center");
  const yBox = await y.boundingBox();
  const sizeBox = await size.boundingBox();
  if (!yBox || !sizeBox) throw new Error("Show placement fields have no box");
  expect(yBox.x + yBox.width).toBeLessThanOrEqual(sizeBox.x + 1);
  await expect(y).toHaveValue("0.92");
  await expect(size).toHaveValue("100");

  await y.fill("1.25");
  await y.press("Enter");
  await size.fill("150");
  await size.press("Enter");
  await expect(position).toHaveValue("center");
  const stepState = () =>
    page.evaluate(() => {
      const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
      return store.getState().snapshot.project.scenes.rooftop.steps[2];
    });
  expect((await stepState()).position).toEqual({ x: 0.5, y: 1.25 });
  expect((await stepState()).scale).toBe(1.5);

  // Returning y to the default keeps the preset, and the stored shape is "center".
  await y.fill("0.92");
  await y.press("Enter");
  await expect(position).toHaveValue("center");
  expect((await stepState()).position).toBe("center");
  await y.fill("1.25");
  await y.press("Enter");
  await expect(position).toHaveValue("center");
  expect((await stepState()).position).toEqual({ x: 0.5, y: 1.25 });

  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".notice[role=\"status\"]")).toContainText("Saved");
  await page.locator(".scene-list").getByRole("button", { name: /Hallway/ }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await selectStep(page, 2);
  await expect(panel(page).locator('select[data-issue-field="position"]')).toHaveValue("center");
  await expect(panel(page).getByLabel("Vertical position (0..3)", { exact: true })).toHaveValue("1.25");
  await expect(panel(page).getByLabel("Size (10–400%)", { exact: true })).toHaveValue("150");
  expect((await stepState()).position).toEqual({ x: 0.5, y: 1.25 });
  expect((await stepState()).scale).toBe(1.5);
});

test("v8 Show step: Esc in Size/Y restores the previous value and leaves the project clean", async ({ page }) => {
  await openDemo(page);
  await selectStep(page, 2); // Rooftop: background, music, show
  const y = panel(page).getByLabel("Vertical position (0..3)", { exact: true });
  const size = panel(page).getByLabel("Size (10–400%)", { exact: true });
  const stepState = () =>
    page.evaluate(() => {
      const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
      const state = store.getState();
      return { step: state.snapshot.project.scenes.rooftop.steps[2], dirty: state.dirty };
    });
  const before = await stepState();
  await size.focus();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("150");
  await page.keyboard.press("Escape");
  await expect(size).toHaveValue("100");
  const afterSizeEsc = await stepState();
  expect(afterSizeEsc.step.scale).toBe(before.step.scale);
  expect(afterSizeEsc.dirty).toBe(false);

  await y.focus();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("1.4");
  await page.keyboard.press("Escape");
  await expect(y).toHaveValue("0.92");
  const afterYEsc = await stepState();
  expect(afterYEsc.step.position).toEqual(before.step.position);
  expect(afterYEsc.dirty).toBe(false);

  // After a committed edit, Esc cancels only the new draft.
  await size.fill("150");
  await size.press("Enter");
  await expect(size).toHaveValue("150");
  await size.focus();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("220");
  await page.keyboard.press("Escape");
  await expect(size).toHaveValue("150");
  expect((await stepState()).step.scale).toBe(1.5);
});

test("v8 Show step: existing custom x=1.2 opens and the slider stays in the core −0.5..1.5 range", async ({ page }) => {
  await openDemo(page);
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    store.getState().mutateProject((project: any) => {
      const scene = project.scenes.rooftop;
      const steps = scene.steps.map((step: any, index: number) =>
        index === 2 ? { ...step, position: { x: 1.2 } } : step,
      );
      return { ...project, scenes: { ...project.scenes, rooftop: { ...scene, steps } } };
    });
  });
  await selectStep(page, 2);
  const position = panel(page).locator('select[data-issue-field="position"]');
  const slider = panel(page).getByLabel("Custom position", { exact: true });
  const value = panel(page).getByLabel("Custom position value", { exact: true });
  await expect(position).toHaveValue("custom");
  await expect(slider).toHaveValue("1.2");
  await expect(slider).toHaveAttribute("min", "-0.5");
  await expect(slider).toHaveAttribute("max", "1.5");
  await expect(value).toHaveValue("1.2");
  await slider.fill("1.4");
  await expect(value).toHaveValue("1.4");
  const stepPosition = () =>
    page.evaluate(() => {
      const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
      return store.getState().snapshot.project.scenes.rooftop.steps[2].position;
    });
  expect((await stepPosition()).x).toBe(1.4);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".notice[role=\"status\"]")).toContainText("Saved");
  await page.locator(".scene-list").getByRole("button", { name: /Hallway/ }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await selectStep(page, 2);
  await expect(panel(page).getByLabel("Custom position", { exact: true })).toHaveValue("1.4");
  expect((await stepPosition()).x).toBe(1.4);
});
