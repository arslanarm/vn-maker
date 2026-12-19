import { expect, test, type Page } from "@playwright/test";
import { everyStep, panel, showMoments } from "./v2";

const stepOrder = (page: Page) =>
  page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    return store.snapshot.project.scenes.rooftop.steps.map((step: { type: string }) => step.type) as string[];
  });

const optionOrder = (page: Page) =>
  page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    return store.snapshot.project.scenes.rooftop.exit.options?.map((option: { text: string }) => option.text) as string[];
  });

test("steps and choice answers reorder by dragging, and the order is saved", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("heading", { name: "Scenes" }).waitFor();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();

  expect(await stepOrder(page)).toEqual(["background", "music", "show", "line", "line", "sound"]);

  // Drag the show card (index 2) past the background card (index 0).
  await everyStep(page);
  const from = (await page.getByTestId("strip-step-2").boundingBox())!;
  const to = (await page.getByTestId("strip-step-0").boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 - 10, from.y + from.height / 2, { steps: 3 });
  await page.mouse.move(to.x + to.width / 2 - 4, to.y + to.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect.poll(() => stepOrder(page)).toEqual(["show", "background", "music", "line", "line", "sound"]);

  // Keyboard: Alt+↓ moves the background step after the music step.
  await page.getByTestId("strip-step-1").focus();
  await page.keyboard.press("Alt+ArrowDown");
  await expect.poll(() => stepOrder(page)).toEqual(["show", "music", "background", "line", "line", "sound"]);
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeEnabled();

  // Ending choice answers reorder by dragging in the v2 ChoicePanel.
  await showMoments(page);
  await page.getByTestId("moment-ending").click();
  await expect(panel(page)).toHaveAttribute("data-ending", "choice");
  expect((await optionOrder(page))[0]).toBe("Say hello");
  await page.getByTestId("stage-answer-grip-1").dragTo(page.getByTestId("stage-panel-answer-0"));
  await expect.poll(() => optionOrder(page)).toEqual(["好的 — уйти", "Say hello"]);

  const save = page.getByRole("button", { name: "Save", exact: true });
  const savedNotice = page.locator('.notice[role="status"]');
  await expect(async () => {
    if (!(await savedNotice.isVisible())) {
      await save.click({ timeout: 2000 }).catch(() => {});
    }
    await expect(savedNotice).toContainText("Saved", { timeout: 1500 });
  }).toPass({ timeout: 10_000 });
  const saved = await page.evaluate(() => {
    const mock = (window as unknown as {
      __VN_MOCK_SAVED_PROJECT__?: () => { scenes: Record<string, { steps: { type: string }[]; exit: { options?: { text: string }[] } }> } | null;
    }).__VN_MOCK_SAVED_PROJECT__?.();
    return {
      steps: mock?.scenes.rooftop.steps.map((step) => step.type),
      options: mock?.scenes.rooftop.exit.options?.map((option) => option.text),
    };
  });
  expect(saved).toEqual({
    steps: ["show", "music", "background", "line", "line", "sound"],
    options: ["好的 — уйти", "Say hello"],
  });
});
