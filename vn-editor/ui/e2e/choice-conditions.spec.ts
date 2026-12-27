import { expect, test } from "@playwright/test";
import {
  addAnswerCondition,
  addStep,
  answerConditionEditor,
  answerConditionField,
  everyStep,
  panel,
  selectStep,
  selectStepByText,
} from "./v2";

test("answer condition: Remember a value shows or dims answer 2 in the preview, and can be removed", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  // A new Yes/No variable; it starts as No.
  await page.getByRole("button", { name: "Project", exact: true }).click();
  await page.getByRole("button", { name: "+ New variable" }).click();
  const name = page.getByLabel("Variable name variable_1");
  await name.fill("ready");
  await name.blur();
  await expect(page.getByLabel("Variable name ready")).toBeVisible();

  await page.getByRole("button", { name: "Scenes", exact: true }).click();
  await page.getByRole("button", { name: /Talking with Anna/ }).click();
  // "Remember something": ready = Yes.
  await addStep(page, "set");
  const variable = panel(page).locator('[data-issue-field="variable"]');
  await variable.selectOption("ready");
  await panel(page).locator('[data-issue-field="value"]').selectOption("true");

  // Move the set step just before the mid-scene choice.
  const indices = await page.evaluate(() => {
    const s = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    const steps = s.snapshot.project.scenes[s.sceneId].steps as { type: string }[];
    return { choice: steps.findIndex((step) => step.type === "choice"), set: steps.findIndex((step) => step.type === "set") };
  });
  await everyStep(page);
  for (let at = indices.set; at > indices.choice; at -= 1) {
    await page.getByTestId(`strip-step-${at}`).focus();
    await page.keyboard.press("Alt+ArrowUp");
    await expect(page.getByTestId(`strip-step-${at - 1}`)).toHaveClass(/active/);
  }

  // Answer 2 is shown only when ready = Yes.
  await selectStepByText(page, /2 answers/);
  const editor = await addAnswerCondition(page, 1);
  await answerConditionField(page, 1).selectOption("ready");
  // Yes/No merges the comparison and value into yes | no segments, with no ordering operators.
  await expect(editor.locator('.condition-row select[data-issue-field$=".op"]')).toHaveCount(0);
  await expect(editor.getByRole("radio")).toHaveText(["yes", "no"]);
  await editor.getByRole("radio", { name: "yes" }).click();
  await expect(editor).toBeVisible();

  // Collapsing shows the "if: ..." line using the variable's display name.
  await panel(page).getByTestId("stage-answer-condition-1").click();
  const summary = panel(page).getByTestId("stage-answer-condition-summary-1");
  await expect(summary).toHaveText("if: ready = yes");
  await expect(panel(page).getByTestId("stage-answer-condition-editor-1")).toHaveCount(0);
  await summary.click();
  await expect(panel(page).getByTestId("stage-answer-condition-editor-1")).toBeVisible();

  const player = page.frameLocator('iframe[data-testid="preview-frame"]');
  await expect(player.locator("#still-choices")).toContainText("Leave now", { timeout: 5000 });

  // ready = No hides answer 2 in the game: here it is dimmed and says why.
  await selectStep(page, indices.choice);
  await panel(page).locator('[data-issue-field="value"]').selectOption("false");
  await selectStepByText(page, /2 answers/);
  await expect(player.locator("#still-choices")).toContainText("Ask about school", { timeout: 5000 });
  const second = player.locator("#still-choices > div").nth(1);
  await expect(second).toHaveText("Leave now");
  await expect(second).toHaveCSS("opacity", "0.45", { timeout: 5000 });
  await expect(page.getByTestId("stage-destination-1").getByRole("button")).toHaveAttribute("title", /^hidden · if ready = yes → /);

  // Removing the condition shows it again with ready = No.
  const reopened = await answerConditionEditor(page, 1);
  await reopened.getByTestId("stage-answer-remove-condition-1").click();
  await expect(panel(page).getByTestId("stage-answer-condition-editor-1")).toHaveCount(0);
  await expect(page.getByTestId("stage-note")).toContainText("Condition removed.");
  await expect(page.getByTestId("stage-note").getByRole("button", { name: "Undo" })).toBeVisible();
  await expect(second).toHaveCSS("opacity", "1", { timeout: 5000 });
  await expect(page.getByTestId("stage-answer-hidden-if-1")).toHaveCount(0);
});

test("Problems → Fix on a bad answer condition focuses that answer's variable in the v2 panel", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  await page.evaluate(async () => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    store.mutateProject((project: any) => {
      const talk = project.scenes.talk;
      const steps = talk.steps.map((step: any) =>
        step.type === "choice"
          ? { ...step, options: step.options.map((option: any, index: number) =>
              index === 1 ? { ...option, condition: { all: [{ variable: "missing", op: "eq", value: true }] } } : option,
            ) }
          : step,
      );
      return { ...project, scenes: { ...project.scenes, talk: { ...talk, steps } } };
    });
    await store.validateNow();
  });
  await page.locator(".rail").getByRole("button", { name: /Problems/ }).click();
  await expect(page.getByTestId("problems-panel")).toBeVisible();
  const card = page.getByTestId("problem-card").filter({ hasText: /missing/ }).first();
  await card.locator(".v2-problem-main").click();
  await card.getByTestId("problem-action").click();
  const field = panel(page).locator('[data-issue-field="options[1].condition.all[0].variable"]');
  await expect(field).toHaveCount(1);
  await expect(field).toBeFocused();
  await expect(panel(page).getByTestId("stage-answer-condition-editor-1")).toBeVisible();
  await expect(panel(page).locator(".stage-condition-issue")).toContainText(/missing/i);
});

test("answer condition stays usable at 1280×720 with the tutorial open", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  await page.getByTestId("welcome-start-tutorial").click();
  // The task's title only opens it; "Show me" goes to the choice (QA M1).
  await page.getByTestId("tutorial-step-add_choice").locator("button.tutorial-step").click();
  await page.getByTestId("tutorial-show-add_choice").click();
  await expect(panel(page)).toHaveAttribute("data-choice", "step");
  await panel(page).getByTestId("stage-answer-condition-0").click();
  const editor = panel(page).getByTestId("stage-answer-condition-editor-0");
  await expect(editor).toBeVisible();
  // No variables yet: the draft picker shows "New" straight away.
  await expect(editor.locator(".variable-select select")).toBeVisible();
  await editor.locator(".variable-select").getByRole("button", { name: "New" }).click();
  // Even in the narrower panel the name keeps a readable full row.
  expect((await editor.getByLabel("New variable name").boundingBox())!.width).toBeGreaterThanOrEqual(200);
  await editor.getByLabel("New variable name").fill("ready");
  await editor.getByRole("button", { name: "Add" }).click();
  await expect(editor.getByRole("radio")).toHaveText(["yes", "no"]);

  // The bool segments, variable select and buttons keep usable widths; nothing runs off the panel.
  const boxes = await editor.evaluate((root) => {
    const panel = root.closest('[data-testid="stage-inspector"]')!.getBoundingClientRect();
    return {
      panelLeft: panel.left,
      panelRight: panel.right,
      controls: [...root.querySelectorAll<HTMLElement>("select, button[role=radio], .variable-select select")].map((el) => {
        const r = el.getBoundingClientRect();
        return { text: (el.textContent || el.getAttribute("aria-label") || "select").trim(), width: r.width, left: r.left, right: r.right };
      }),
    };
  });
  for (const control of boxes.controls) {
    expect(control.width, control.text).toBeGreaterThanOrEqual(40);
    expect(control.left, control.text).toBeGreaterThanOrEqual(boxes.panelLeft - 1);
    expect(control.right, control.text).toBeLessThanOrEqual(boxes.panelRight + 1);
  }

  // The step footer scrolls into view and is not covered by the open tutorial.
  const footer = panel(page).getByTestId("stage-delete-step");
  await footer.scrollIntoViewIfNeeded();
  await expect(footer).toBeVisible();
  const covered = await footer.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return top === el || el.contains(top);
  });
  expect(covered).toBe(true);
});
