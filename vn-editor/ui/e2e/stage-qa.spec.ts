import { expect, test, type Page } from "@playwright/test";

// Fixes from the QA walk of story editing on the stage (wiki
// `reports/qa-stage-editing`, task #ffw8qwxa). Each test names its finding.

type Step = { id: string; type: string; speaker?: string; text?: string; options?: Array<{ label: string; then: unknown }> };
type Scene = { title: string; steps: Step[]; exit: { type: string; options?: Array<{ text: string; goto: string }> } };
type Store = {
  getState(): {
    sceneId: string;
    visualSelectedId: string | null;
    snapshot: { project: { scenes: Record<string, Scene> } };
    mutateProject(f: (p: never) => unknown): void;
  };
};

const state = (page: Page) => page.evaluate(() => {
  const { sceneId, visualSelectedId } = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
  return { sceneId, visualSelectedId };
});
async function scene(page: Page): Promise<Scene> {
  return page.evaluate(() => {
    const current = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
    return current.snapshot.project.scenes[current.sceneId];
  });
}

const RU = { open: "Открыть демо-проект" };

async function openDemo(page: Page, locale: "en" | "ru") {
  await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
  await page.goto("/");
  await page.getByRole("button", { name: locale === "ru" ? RU.open : "Open demo project" }).click();
  await page.waitForFunction(() => Boolean((window as unknown as { __VN_EDITOR_STORE__?: Store }).__VN_EDITOR_STORE__?.getState().sceneId));
}

/** The demo's first scene as: a line by Anna, a choice, a line. */
async function openScene(page: Page, locale: "en" | "ru" = "en") {
  await openDemo(page, locale);
  await page.evaluate(() => {
    const { sceneId, mutateProject } = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
    mutateProject((project: never) => {
      const all = project as unknown as { scenes: Record<string, { steps: Step[] }> };
      const others = Object.keys(all.scenes).filter((id) => id !== sceneId);
      const backgrounds = all.scenes[sceneId].steps.filter((step) => step.type === "background").slice(0, 1);
      return {
        ...all,
        scenes: {
          ...all.scenes,
          [sceneId]: {
            ...all.scenes[sceneId],
            steps: [
              ...backgrounds,
              { type: "line", id: "one", speaker: "anna", text: "One two three" },
              { type: "choice", id: "ask", options: [{ label: "Stay", then: "continue" }, { label: "Climb down", then: { goto: others[0] } }] },
              { type: "line", id: "after", text: "After." },
            ],
          },
        },
      };
    });
  });
  const stage = page.getByTestId("story-stage");
  await page.getByTestId("moment-0").click();
  await expect(stage).toHaveAttribute("data-stage-mode", "live", { timeout: 30_000 });
  await expect(page.locator('[data-stage-item="game.dialogue.text"]')).toBeAttached();
  return stage;
}

async function typeInLine(page: Page) {
  await page.locator('[data-stage-item="game.dialogue.text"]').focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("stage-text")).toHaveAttribute("data-ready", "true");
  await expect(page.getByTestId("stage-format-bar")).toBeVisible();
}

/** Nothing of the typing is left on the stage. */
async function typingGone(page: Page) {
  await expect(page.getByTestId("stage-text")).toHaveCount(0);
  await expect(page.getByTestId("stage-format-bar")).toHaveCount(0);
  await expect(page.getByTestId("stage-format-more")).toHaveCount(0);
}

for (const locale of ["en", "ru"] as const) {
  test(`F1: the typing field and its bar close when the line is left (${locale})`, async ({ page }) => {
    const stage = await openScene(page, locale);
    const box = (await stage.boundingBox())!;

    // A click on the background.
    await typeInLine(page);
    await page.getByTestId("stage-format-bar").locator(".stage-format-more").click();
    await expect(page.getByTestId("stage-format-more")).toBeVisible();
    await page.mouse.click(box.x + box.width * 0.04, box.y + box.height * 0.06);
    await typingGone(page);
    expect((await state(page)).visualSelectedId).not.toBe("game.dialogue.text");

    // Esc from the bar (focus on its font list): the field goes with the selection.
    await typeInLine(page);
    await page.getByTestId("stage-format-bar").locator("select").focus();
    await page.keyboard.press("Escape");
    await typingGone(page);

    // Another moment: the old words don't float over its answers.
    await typeInLine(page);
    await page.getByTestId("moment-1").click();
    await typingGone(page);
    await expect(page.locator('[data-stage-item="game.choice.1"]')).toBeAttached({ timeout: 15_000 });
    // The answer's destination menu is free to use.
    await page.getByTestId("stage-destination-1").getByRole("button").click();
    await expect(page.getByTestId("stage-new-scene")).toBeVisible();
    await page.keyboard.press("Escape");

    // Another item selected while typing.
    await page.getByTestId("moment-0").click();
    await expect(page.locator('[data-stage-item="game.dialogue.text"]')).toBeAttached();
    await typeInLine(page);
    await page.locator('[data-stage-item="game.background"]').focus();
    await typingGone(page);
    expect((await state(page)).visualSelectedId).toBe("game.background");
  });

  test(`F1: Play closes typing and drops the line's outline (${locale})`, async ({ page }) => {
    await openScene(page, locale);
    await typeInLine(page);
    await page.getByTestId("preview-play-transition").click();
    await typingGone(page);
    await expect(page.getByTestId("stage-selected")).toHaveCount(0);
    // Play from here, too.
    await page.getByTestId("moment-0").click();
    await page.locator('[data-stage-item="game.dialogue.text"]').focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("stage-text")).toHaveAttribute("data-ready", "true");
    await page.getByRole("button", { name: locale === "ru" ? "Играть отсюда" : "Play from here" }).click();
    await typingGone(page);
    await expect(page.getByTestId("stage-selected")).toHaveCount(0);
  });
}

const answerText = (page: Page) => page.locator('[data-testid="stage-answer-text"][data-ready] .stage-text-field');

for (const locale of ["en", "ru"] as const) {
  test(`F2: a choice that ends the scene is drawn on the stage and typed there (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    expect((await state(page)).sceneId).toBe("rooftop");
    const stage = page.getByTestId("story-stage");
    // Rooftop's last moment: a sound, then the scene's own choice.
    await page.getByTestId("moment-2").click();
    await expect(stage).toHaveAttribute("data-stage-mode", "live", { timeout: 30_000 });
    const first = page.locator('[data-stage-item="game.choice.0"]');
    await expect(first).toBeAttached({ timeout: 15_000 });
    await expect(page.locator('[data-stage-item="game.choice.1"]')).toBeAttached();
    await expect(page.getByTestId("stage-destination-0")).toContainText("Talking with Anna");
    const button = (await first.boundingBox())!;
    await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
    await expect(answerText(page)).toBeFocused();
    await expect(answerText(page)).toHaveText("Say hello");
    await page.keyboard.type(" again");
    await expect.poll(async () => (await scene(page)).exit.options![0].text).toBe("Say hello again");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("stage-answer-text")).toHaveCount(0);
    // An earlier moment shows no answers.
    await page.getByTestId("moment-1").click();
    await expect(first).toHaveCount(0);
  });
}

for (const locale of ["en", "ru"] as const) {
  test(`F3: a project opens on moment 1 as its card shows it, character and line (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    const stage = page.getByTestId("story-stage");
    await expect(stage).toHaveAttribute("data-stage-mode", "live", { timeout: 30_000 });
    await expect(page.getByTestId("moment-0")).toHaveClass(/active/);
    // Nothing clicked: Anna and her line are on the stage, ready to click.
    await expect(page.locator('[data-stage-item="game.sprite.anna"]')).toBeAttached({ timeout: 15_000 });
    await expect(page.locator('[data-stage-item="game.dialogue.text"]')).toBeAttached();
    // Another scene opens the same way.
    await page.getByRole("banner").getByLabel(locale === "ru" ? "Сцены" : "Scenes").selectOption("talk");
    await expect(page.getByTestId("moment-0")).toHaveClass(/active/);
    await expect(page.locator('[data-stage-item="game.dialogue.text"]')).toBeAttached({ timeout: 15_000 });
  });
}
