import { expect, test, type Page } from "@playwright/test";
import { panel as stagePanel, typeLineOnStage } from "./v2";

type Store = { getState: () => any };

async function state(page: Page) {
  return page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState());
}

async function clickStep(page: Page, id: string) {
  await page.getByTestId(`tutorial-step-${id}`).locator("button.tutorial-step").click();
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

  await clickStep(page, "change_line");
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  await page.waitForFunction(() => Boolean(document.querySelector('[data-testid="stage-line-text"], [data-testid="stage-text"]')), null, { timeout: 10_000 });
  const lineArea = page.getByTestId("stage-line-text");
  if (await lineArea.isVisible().catch(() => false)) await lineArea.fill("My very first line");
  else await typeLineOnStage(page, "My very first line");
  await expect(page.getByTestId("tutorial-step-change_line")).toHaveAttribute("data-done", "1");

  await clickStep(page, "add_choice");
  await stagePanel(page).getByTestId("stage-add-answer").click();
  await stagePanel(page).getByLabel("Answer 3").fill("A new choice");
  await expect(page.getByTestId("tutorial-step-add_choice")).toHaveAttribute("data-done", "1");

  await clickStep(page, "swap_background");
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
    store.mutateProject((project: any) => ({
      ...project,
      scenes: {
        ...project.scenes,
        welcome: {
          ...project.scenes.welcome,
          steps: project.scenes.welcome.steps.map((step: any) =>
            step.id === "bg" ? { ...step, asset: "assets/images/bg_hallway.png" } : step,
          ),
        },
      },
    }));
  });
  await expect(page.getByTestId("tutorial-step-swap_background")).toHaveAttribute("data-done", "1");

  await clickStep(page, "apply_style");
  await expect(page.getByTestId("style-gallery")).toBeVisible();
  await page.getByTestId("style-card-paper").locator("button.style-card-main").click();
  await page.getByTestId("style-apply").click();
  await expect(page.getByTestId("tutorial-step-apply_style")).toHaveAttribute("data-done", "1");
  await expect(page.getByTestId("tutorial-step-change_box_colour")).toHaveAttribute("data-done", "0");

  await clickStep(page, "change_box_colour");
  // The step opens Design on the game screen; pick the dialogue box and
  // change its colour in the inspector.
  await expect(page.getByTestId("strip-card-game")).toHaveClass(/active/);
  await page.evaluate(() => {
    const store = (window as unknown as {
      __VN_EDITOR_STORE__: { getState(): { setVisualSelectedId(id: string): void } };
    }).__VN_EDITOR_STORE__;
    store.getState().setVisualSelectedId("game.dialogue.box");
  });
  const inspector = page.getByTestId("v2-inspector");
  await expect(inspector).toHaveAttribute("data-owner", "game.dialogue.box");
  await inspector.getByTestId("inspector-setting-dialogue.box.color").locator('input[type="color"]').fill("#ff00aa");
  await expect(page.getByTestId("tutorial-step-change_box_colour")).toHaveAttribute("data-done", "1");

  await clickStep(page, "move_quick_bar");
  const overlay = page.getByTestId("visual-overlay");
  await expect(overlay).toHaveAttribute("data-visual-supported", "1");
  const overlayBox = await overlay.boundingBox();
  if (!overlayBox) throw new Error("no overlay");
  const point = { x: overlayBox.x + overlayBox.width * 0.5, y: overlayBox.y + overlayBox.height * 0.96 };
  await page.mouse.click(point.x, point.y);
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

  await clickStep(page, "press_play");
  await expect(page.getByTestId("tutorial-step-press_play")).toHaveAttribute("data-done", "1");
  await page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState().closePreview());

  await clickStep(page, "export_web");
  await page.getByRole("button", { name: "Choose folder…" }).click();
  await page.getByRole("button", { name: "Export for browser" }).click();
  await expect(page.locator(".export-result[role=\"status\"]")).toContainText("Export finished", { timeout: 15000 });
  await expect(page.getByTestId("tutorial-step-export_web")).toHaveAttribute("data-done", "1");
  await expect(page.getByTestId("tutorial-progress")).toContainText("All done");
  await expect(page.getByTestId("tutorial-progress")).toHaveAttribute("data-done", "8");

  await page.reload();
  await page.getByTestId("welcome-start-tutorial").click();
  await expect(page.getByTestId("tutorial-panel")).toBeVisible();
  await expect(page.getByTestId("tutorial-progress")).toHaveAttribute("data-done", "8");
  await expect(page.getByTestId("tutorial-progress")).toContainText("All done");

  await page.getByTestId("tutorial-reset").click();
  await expect(page.getByTestId("tutorial-reset-dialog")).toBeVisible();
  await page.getByTestId("tutorial-reset-cancel").click();
  await expect(page.getByTestId("tutorial-reset-dialog")).toHaveCount(0);
  await expect(page.getByTestId("tutorial-progress")).toHaveAttribute("data-done", "8");
  await page.getByTestId("tutorial-reset").click();
  await page.getByTestId("tutorial-reset-confirm").click();
  await expect(page.getByTestId("tutorial-progress")).toHaveAttribute("data-done", "0");
  await expect(page.getByTestId("tutorial-step-change_box_colour")).toHaveAttribute("data-done", "0");
  await expect(page.locator(".notice[role=\"status\"]")).toContainText("Tutorial reset");
});

test("tutorial: Help menu opens tutorial, reset dialog is Escape-dismissable, ru UI uses «вы»", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("language-switch").selectOption("ru");
  await expect(page.getByTestId("welcome-start-tutorial")).toHaveText("Начать обучение");
  await expect(page.getByTestId("help-button")).toHaveText("Справка");
  await page.getByTestId("help-button").click();
  await expect(page.getByTestId("help-menu")).toContainText("Изучите VN-Maker");
  await page.getByTestId("help-open-tutorial").click();
  await expect(page.getByTestId("tutorial-panel")).toBeVisible();
  await expect(page.getByTestId("tutorial-panel")).toContainText("Ваша первая новелла");
  await page.getByTestId("tutorial-reset").click();
  await expect(page.getByTestId("tutorial-reset-dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("tutorial-reset-dialog")).toHaveCount(0);
  await expect(page.getByTestId("tutorial-panel")).toBeVisible();
});
