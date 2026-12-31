import { expect, test, type Page } from "@playwright/test";

type Store = { getState: () => any };

async function state(page: Page) {
  return page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState());
}

async function clickStep(page: Page, id: string) {
  await page.getByTestId(`tutorial-step-${id}`).locator("button.tutorial-step").click();
}

/** The task's title only opens it; "Show me" does what it says (QA M1). */
async function showMe(page: Page, id: string) {
  await clickStep(page, id);
  await page.getByTestId(`tutorial-show-${id}`).click();
}

async function lineText(page: Page): Promise<string> {
  return page.evaluate(() => {
    const steps = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState().snapshot.project.scenes.welcome.steps;
    return steps.find((step: { id: string }) => step.id === "intro_line").text;
  });
}

test("tutorial: first run, all 8 steps, style_floor, persistence, reset", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("welcome-tutorial-card")).toBeVisible();
  await expect(page.getByTestId("welcome-start-tutorial")).toHaveClass(/primary/);
  await expect(page.getByTestId("welcome-example-card")).toContainText("Open demo project");
  await page.getByTestId("welcome-start-tutorial").click();
  const panel = page.getByTestId("tutorial-panel");
  await expect(panel).toBeVisible();
  await expect(page.getByTestId("tutorial-progress")).toContainText("0 of 8");
  const historyBefore = await state(page);
  expect(historyBefore.canUndo).toBe(false);
  expect(historyBefore.dirty).toBe(false);

  // T1: "Show me" types on the stage's line, after its last letter (QA M1).
  await showMe(page, "change_line");
  const lineField = page.locator(".stage-text-field");
  await expect(lineField).toBeFocused({ timeout: 15_000 });
  await expect(page.getByTestId("stage-text")).toHaveAttribute("data-ready", "true");
  const before = await lineText(page);
  await page.keyboard.type(" Mine.");
  await expect.poll(() => lineText(page)).toBe(`${before} Mine.`);
  await expect(page.getByTestId("tutorial-step-change_line")).toHaveAttribute("data-done", "1");
  await page.keyboard.press("Escape");

  // T2: the choice's last answer is typed on the stage; Enter adds the next.
  await showMe(page, "add_choice");
  const answerField = page.getByTestId("stage-answer-text").locator(".stage-text-field");
  await expect(answerField).toBeFocused({ timeout: 15_000 });
  await expect(page.getByTestId("stage-answer-text")).toHaveAttribute("data-ready", "true");
  // The cursor is after the answer's last letter: what is typed goes at its end.
  const options = () => page.evaluate(() => {
    const steps = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState().snapshot.project.scenes.workshop.steps;
    return steps.find((step: { id: string }) => step.id === "branch").options.map((option: { label: string }) => option.label);
  });
  const answersBefore = await options();
  await page.keyboard.type("!");
  await expect.poll(options).toEqual([...answersBefore.slice(0, -1), `${answersBefore.at(-1)}!`]);
  await page.keyboard.press("Enter");
  await page.keyboard.type("A new choice");
  await expect(page.getByTestId("tutorial-step-add_choice")).toHaveAttribute("data-done", "1");
  await page.keyboard.press("Escape");

  // T3: the background's moment with the shelf on Pictures; a click swaps it.
  await showMe(page, "swap_background");
  const shelf = page.getByTestId("stage-shelf");
  await expect(shelf.getByRole("radio", { checked: true })).toHaveText("Pictures");
  // The moment as its card shows it (its line, step 3), not the bare picture
  // of its first step.
  await expect(page.getByTestId("moment-0")).toHaveClass(/active/);
  await page.getByTestId("strip-mode-toggle").click();
  await expect(page.getByTestId("strip-step-2")).toHaveClass(/active/);
  await expect(page.getByTestId("strip-step-0")).not.toHaveClass(/active/);
  await page.getByTestId("strip-mode-toggle").click();
  await expect(page.getByTestId("moment-0")).toHaveClass(/active/);
  await expect(page.getByTestId("story-stage")).toHaveAttribute("data-stage-mode", "live", { timeout: 15_000 });
  await shelf.locator('[data-shelf-item="picture:assets/images/bg_hallway.png"]').click();
  await expect(page.getByTestId("tutorial-step-swap_background")).toHaveAttribute("data-done", "1");

  await showMe(page, "apply_style");
  await expect(page.getByTestId("style-gallery")).toBeVisible();
  await page.getByTestId("style-card-paper").locator("button.style-card-main").click();
  await page.getByTestId("style-apply").click();
  await expect(page.getByTestId("tutorial-step-apply_style")).toHaveAttribute("data-done", "1");
  await expect(page.getByTestId("tutorial-step-change_box_colour")).toHaveAttribute("data-done", "0");

  await showMe(page, "change_box_colour");
  // The step opens Design on the game screen; pick the dialogue box and
  // change its colour in the inspector.
  await expect(page.getByTestId("strip-card-game")).toHaveClass(/active/);
  // "Show me" selects the dialogue box itself: only the colour is left (#ns9fqdp9).
  const inspector = page.getByTestId("v2-inspector");
  await expect(inspector).toHaveAttribute("data-owner", "game.dialogue.box");
  await inspector.getByTestId("inspector-setting-dialogue.box.color").locator('input[type="color"]').fill("#ff00aa");
  await expect(page.getByTestId("tutorial-step-change_box_colour")).toHaveAttribute("data-done", "1");

  await showMe(page, "move_quick_bar");
  const overlay = page.getByTestId("visual-overlay");
  await expect(overlay).toHaveAttribute("data-visual-supported", "1");
  await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("src", /screen=game/);
  await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("data-preview-ready", "1");
  const player = page.frameLocator('iframe[title="player-preview"]');
  // Click a drawn button, then its parent label to select the bar itself.
  // Hover first: once the outline names the button, the preview that
  // answers is the one drawn (it may still reload after the colour edit).
  await expect(async () => {
    const box = (await player.locator('[data-mock-quick-button="auto"]').boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await expect(page.getByTestId("visual-outline-hover")).toHaveAttribute("data-visual-element-id", "game.quick.button.auto", { timeout: 1000 });
  }).toPass();
  const buttonBox = (await player.locator('[data-mock-quick-button="auto"]').boundingBox())!;
  await page.mouse.click(buttonBox.x + buttonBox.width * 0.5, buttonBox.y + buttonBox.height * 0.5);
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "game.quick.button.auto");
  await page.getByTestId("visual-parent-label").click();
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "game.quick.inline");
  const drag = page.getByTestId("visual-drag-move");
  const dragBox = await drag.boundingBox();
  if (!dragBox) throw new Error("no quick bar drag box");
  await page.keyboard.down("Alt");
  await page.mouse.move(dragBox.x + dragBox.width / 2, dragBox.y + dragBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(dragBox.x + dragBox.width / 2 + 24, dragBox.y + dragBox.height / 2 - 24, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up("Alt");
  await expect(page.getByTestId("tutorial-step-move_quick_bar")).toHaveAttribute("data-done", "1");

  // Opening the task or "Show me" points at Play; only pressing it counts.
  await showMe(page, "press_play");
  await expect(page.getByTestId("play-from-here")).toBeFocused();
  await expect(page.getByTestId("tutorial-step-press_play")).toHaveAttribute("data-done", "0");
  await page.getByTestId("play-from-here").click();
  await expect(page.getByTestId("tutorial-step-press_play")).toHaveAttribute("data-done", "1");
  await page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState().closePreview());

  await showMe(page, "export_web");
  await page.getByRole("button", { name: "Choose folder…" }).click();
  await page.getByRole("button", { name: "Export for browser" }).click();
  await expect(page.locator(".export-result[role=\"status\"]")).toContainText("Export finished", { timeout: 15000 });
  await expect(page.getByTestId("tutorial-step-export_web")).toHaveAttribute("data-done", "1");
  await expect(page.getByTestId("tutorial-progress")).toContainText("All done");
  await expect(page.getByTestId("tutorial-progress")).toHaveAttribute("data-done", "8");
  // Its words are whole, and the list leaves most of the panel free (#8w93cge4).
  expect(await page.getByTestId("tutorial-progress").evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  expect(await page.getByTestId("tutorial-panel").evaluate((node) => node.clientHeight / node.parentElement!.clientHeight)).toBeLessThan(0.35);

  await page.reload();
  await page.getByTestId("welcome-start-tutorial").click();
  await expect(page.getByTestId("tutorial-panel")).toBeVisible();
  await expect(page.getByTestId("tutorial-progress")).toHaveAttribute("data-done", "8");
  await expect(page.getByTestId("tutorial-progress")).toContainText("All done");

  await page.getByTestId("tutorial-reset").click();
  await expect(page.getByTestId("confirm-dialog")).toBeVisible();
  await page.getByTestId("confirm-cancel").click();
  await expect(page.getByTestId("confirm-dialog")).toHaveCount(0);
  await expect(page.getByTestId("tutorial-progress")).toHaveAttribute("data-done", "8");
  await page.getByTestId("tutorial-reset").click();
  await page.getByTestId("confirm-accept").click();
  await expect(page.getByTestId("tutorial-progress")).toHaveAttribute("data-done", "0");
  await expect(page.getByTestId("tutorial-step-change_box_colour")).toHaveAttribute("data-done", "0");
  await expect(page.locator(".notice[role=\"status\"]")).toContainText("Tutorial reset");
});

test("tutorial: T1 to T8 in order ends at All done; applying a style keeps the box colour ticked (QA M1, M2)", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("welcome-start-tutorial").click();
  await expect(page.getByTestId("tutorial-progress")).toContainText("0 of 8");
  const done = (id: string) => expect(page.getByTestId(`tutorial-step-${id}`)).toHaveAttribute("data-done", "1");

  await showMe(page, "change_line");
  await expect(page.locator(".stage-text-field")).toBeFocused({ timeout: 15_000 });
  await page.keyboard.type(" Mine.");
  await done("change_line");
  await page.keyboard.press("Escape");

  await showMe(page, "add_choice");
  await expect(page.getByTestId("stage-answer-text").locator(".stage-text-field")).toBeFocused({ timeout: 15_000 });
  await page.keyboard.press("Enter");
  await page.keyboard.type("A new choice");
  await done("add_choice");
  await page.keyboard.press("Escape");

  await showMe(page, "swap_background");
  await expect(page.getByTestId("story-stage")).toHaveAttribute("data-stage-mode", "live", { timeout: 15_000 });
  await page.getByTestId("stage-shelf").locator('[data-shelf-item="picture:assets/images/bg_hallway.png"]').click();
  await done("swap_background");

  // T4 before T6, as the list goes.
  await showMe(page, "change_box_colour");
  await expect(page.getByTestId("strip-card-game")).toHaveClass(/active/);
  await page.getByTestId("v2-inspector").getByTestId("inspector-setting-dialogue.box.color").locator('input[type="color"]').fill("#ff00aa");
  await done("change_box_colour");

  await showMe(page, "move_quick_bar");
  const overlay = page.getByTestId("visual-overlay");
  await expect(overlay).toHaveAttribute("data-visual-supported", "1");
  await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("src", /screen=game/);
  await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("data-preview-ready", "1");
  const player = page.frameLocator('iframe[title="player-preview"]');
  const buttonBox = (await player.locator('[data-mock-quick-button="auto"]').boundingBox())!;
  await page.mouse.click(buttonBox.x + buttonBox.width * 0.5, buttonBox.y + buttonBox.height * 0.5);
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "game.quick.button.auto");
  await page.getByTestId("visual-parent-label").click();
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "game.quick.inline");
  const drag = (await page.getByTestId("visual-drag-move").boundingBox())!;
  await page.keyboard.down("Alt");
  await page.mouse.move(drag.x + drag.width / 2, drag.y + drag.height / 2);
  await page.mouse.down();
  await page.mouse.move(drag.x + drag.width / 2 + 24, drag.y + drag.height / 2 - 24, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up("Alt");
  await done("move_quick_bar");

  // The style brings its own box colour: the box colour task stays done.
  await showMe(page, "apply_style");
  await page.getByTestId("style-card-paper").locator("button.style-card-main").click();
  await page.getByTestId("style-apply").click();
  await done("apply_style");
  await done("change_box_colour");
  await done("move_quick_bar");

  await showMe(page, "press_play");
  await page.getByTestId("play-from-here").click();
  await done("press_play");
  await page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState().closePreview());

  await showMe(page, "export_web");
  await page.getByRole("button", { name: "Choose folder…" }).click();
  await page.getByRole("button", { name: "Export for browser" }).click();
  await expect(page.locator(".export-result[role=\"status\"]")).toContainText("Export finished", { timeout: 15000 });
  await done("export_web");
  await expect(page.getByTestId("tutorial-progress")).toContainText("All done");
  await expect(page.getByTestId("tutorial-progress")).toHaveAttribute("data-done", "8");
});

test("tutorial: Help menu opens tutorial, reset dialog is Escape-dismissable, ru UI uses «вы»", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("language-switch").selectOption("ru");
  await expect(page.getByTestId("welcome-start-tutorial").locator("strong")).toHaveText("Начать обучение");
  await expect(page.getByTestId("help-button")).toHaveText("Справка");
  await page.getByTestId("help-button").click();
  await expect(page.getByTestId("help-menu")).toContainText("Изучите VN-Maker");
  await page.getByTestId("help-open-tutorial").click();
  await expect(page.getByTestId("tutorial-panel")).toBeVisible();
  await expect(page.getByTestId("tutorial-panel")).toContainText("Ваша первая новелла");
  // The project the editor names is called the same (#cq8bprge); Anna's own lines stay on «ты».
  const project = () =>
    page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().snapshot?.project ?? null);
  await expect.poll(async () => (await project())?.meta.title).toBe("Ваша первая новелла");
  expect(JSON.stringify((await project())?.scenes)).toContain("это твоя первая визуальная новелла");
  await page.getByTestId("tutorial-reset").click();
  await expect(page.getByTestId("confirm-dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("confirm-dialog")).toHaveCount(0);
  await expect(page.getByTestId("tutorial-panel")).toBeVisible();
});
