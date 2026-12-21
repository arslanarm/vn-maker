import { expect, type Page } from "@playwright/test";

/** Switch the strip to one card per moment or per step, converging even if a
 * toggle click is lost or the mode changes while the click runs. Waits on the
 * strip's own mode attribute instead of a one-shot visibility check. */
export async function setStripMode(page: Page, target: "moments" | "steps") {
  const strip = page.getByTestId("moment-strip");
  await expect(strip).toHaveAttribute("data-strip-mode", /^(moments|steps)$/);
  await expect(async () => {
    if ((await strip.getAttribute("data-strip-mode")) !== target) {
      await page.getByTestId("strip-mode-toggle").click();
    }
    await expect(strip).toHaveAttribute("data-strip-mode", target, { timeout: 1500 });
  }).toPass({ timeout: 10_000 });
  await expect(page.getByTestId(target === "moments" ? "strip-moments" : "strip-steps")).toBeVisible();
}

/** Switch the moment strip to one card per step. */
export async function everyStep(page: Page) {
  await setStripMode(page, "steps");
}

/** Select a step card in the strip; opens its v2 panel. */
export async function selectStep(page: Page, index: number) {
  await everyStep(page);
  await page.getByTestId(`strip-step-${index}`).click();
  await expect(page.getByTestId("stage-inspector")).toBeVisible();
}

/** Back to one card per moment (closes a step panel, as the shell does). */
export async function showMoments(page: Page) {
  await setStripMode(page, "moments");
}

/** Select the first/last step card whose summary contains the text. */
export async function selectStepByText(page: Page, text: string | RegExp, which: "first" | "last" = "first") {
  await everyStep(page);
  const cards = page.getByTestId("strip-steps").getByRole("button").filter({ hasText: text });
  await (which === "first" ? cards.first() : cards.last()).click();
  await expect(page.getByTestId("stage-inspector")).toBeVisible();
}

export async function stepCount(page: Page): Promise<number> {
  return page.evaluate(() => {
    const s = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    return s.snapshot.project.scenes[s.sceneId].steps.length as number;
  });
}

/** Add a step through the strip's "+" menu and select the new card. */
export async function addStep(page: Page, type: string) {
  const ids = () => page.evaluate(() => {
    const s = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    return s.snapshot.project.scenes[s.sceneId].steps.map((step: { id: string }) => step.id) as string[];
  });
  const before = await ids();
  await showMoments(page);
  await page.locator(".v2-new-moment").click();
  await page.getByTestId(`moment-add-type-${type}`).click();
  await expect.poll(async () => (await ids()).length).toBe(before.length + 1);
  const after = await ids();
  const index = after.findIndex((id) => !before.includes(id));
  expect(index).toBeGreaterThanOrEqual(0);
  await selectStep(page, index);
}

export const panel = (page: Page) => page.locator('[data-testid="stage-inspector"]');

/** Open the selected line's stage text field, if it is not open yet. */
export async function lineField(page: Page) {
  if ((await page.getByTestId("stage-text").count()) === 0) {
    await expect(page.getByTestId("story-stage")).toHaveAttribute("data-stage-mode", "live", { timeout: 30_000 });
    const item = page.locator('[data-stage-item="game.dialogue.text"]');
    await expect(item).toBeAttached();
    await item.focus();
    await expect(item).toHaveAttribute("aria-pressed", "true");
    // A newly added line may open this editor by itself (QA F11). A real
    // Enter press can land in the auto-opened field and split the line into a
    // second, empty step. Synthesize the key on the stage item instead: the
    // stage handler opens the editor (or keeps it) and never reaches the field.
    await item.dispatchEvent("keydown", { key: "Enter", code: "Enter", bubbles: true });
  }
  // Also when it was already opening: typing before it is ready races its caret.
  await expect(page.getByTestId("stage-text")).toHaveAttribute("data-ready", "true");
  return page.locator(".stage-text-field");
}

/** Type a whole line through the stage's own text field. */
export async function typeLineOnStage(page: Page, text: string) {
  const field = await lineField(page);
  await field.fill(text);
  await expect(field).toHaveText(text);
  return field;
}

/** Close the stage text field without changing the selection. */
export async function stopTyping(page: Page) {
  await page.locator(".stage-text-field").press("Escape");
  await expect(page.getByTestId("stage-text")).toHaveCount(0);
}

/** Open the answer's condition fold (creating an empty condition if absent). */
export async function answerConditionEditor(page: Page, index: number) {
  const button = panel(page).getByTestId(`stage-answer-condition-${index}`);
  if ((await button.getAttribute("aria-expanded")) !== "true") await button.click();
  const editor = panel(page).getByTestId(`stage-answer-condition-editor-${index}`);
  await expect(editor).toBeVisible();
  return editor;
}

/** Open the answer's condition fold; choosing a variable in its draft row creates the condition. */
export async function addAnswerCondition(page: Page, index: number) {
  return answerConditionEditor(page, index);
}

/** The answer condition's variable select, through its validation field. */
export const answerConditionField = (page: Page, index: number, suffix = "all[0].variable") =>
  panel(page).locator(`[data-issue-field="options[${index}].condition.${suffix}"]`);
