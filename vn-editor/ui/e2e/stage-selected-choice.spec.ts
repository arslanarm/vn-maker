// #29ztwput (QA D8): with an earlier choice in the scene, the stage shows the
// *selected* choice's buttons, typing on them edits that choice, and Enter
// adds an answer that is shown and focused. Typed letters are never lost: if
// the new answer's button doesn't come, the typing goes on in the panel.
// Each test runs in English and Russian.
import { expect, test, type Page } from "@playwright/test";

type Lang = "en" | "ru";
type Option = { label: string; then: unknown };
type Step = { id: string; type: string; text?: string; options?: Option[] };
type Store = {
  getState(): {
    sceneId: string;
    selectScene(id: string): void;
    snapshot: { project: { scenes: Record<string, { steps: Step[] }> } };
    mutateProject(f: (p: never) => unknown): void;
  };
};
type Win = { __VN_EDITOR_STORE__: Store };

const words = {
  en: {
    open: "Open demo project",
    inPanel: "This answer isn't on the stage yet. Finish typing it in the panel.",
    ending: "How it ends",
    // "talk" sets no background of its own: Rooftop's carries over (#9xu2ziyg).
    stay: "Shown: background as at the end of “Rooftop”; jumps before the selected moment are skipped; at moment 2, answer 1 is picked.",
  },
  ru: {
    open: "Открыть демо-проект",
    inPanel: "Этого ответа пока нет на сцене. Допечатайте его в панели.",
    ending: "Как заканчивается сцена",
    stay: "Показано: фон — как в конце «Rooftop»; переходы до выбранного момента пропущены; в моменте 2 выбран ответ 1.",
  },
} as const;

/** The demo's "talk" scene with a second choice after its first one. The
 * first choice's first answer sets a flag that a jump right after it follows
 * out of the scene, so the plain replay never reaches the second choice. */
async function twoChoices(page: Page, lang: Lang, setup?: () => Promise<void>) {
  await page.addInitScript((locale) => localStorage.setItem("vn-editor-locale", locale), lang);
  await page.goto("/");
  if (setup) await setup();
  await page.getByRole("button", { name: words[lang].open }).click();
  await page.waitForFunction(() => Boolean((window as unknown as Win).__VN_EDITOR_STORE__?.getState().sceneId));
  await page.evaluate(() => {
    const state = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    state.selectScene("talk");
    state.mutateProject((project: never) => {
      const all = project as unknown as { scenes: Record<string, { steps: Step[] }> };
      const talk = all.scenes.talk;
      return {
        ...all,
        scenes: {
          ...all.scenes,
          talk: {
            ...talk,
            steps: [
              ...talk.steps,
              { type: "line", id: "later", text: "Later on" },
              { type: "choice", id: "second", options: [{ label: "Stay", then: "continue" }, { label: "Go", then: "continue" }] },
            ],
          },
        },
      };
    });
  });
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().sceneId)).toBe("talk");
  const count = await page.locator('[data-testid^="moment-col-"]').count();
  await page.getByTestId(`moment-${count - 1}`).click();
}

const options = (page: Page, id: string) =>
  page.evaluate((id) => {
    const state = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    return state.snapshot.project.scenes.talk.steps.find((step) => step.id === id)!.options!.map((option) => option.label);
  }, id);
/** The answer's field on the stage: on its button, or the editor's own box
 * when the player's measure doesn't come back in time (busy machine). */
const anyField = (page: Page) =>
  page.locator('[data-testid="stage-answer-text"][data-ready] .stage-text-field, [data-testid="stage-answer-field"]');
const fieldText = (page: Page) =>
  anyField(page).evaluate((node) => (node instanceof HTMLInputElement ? node.value : node.textContent ?? ""));
const shown = (page: Page) => page.frameLocator('iframe[data-testid="preview-frame"]').locator("#still-choices");

async function typeOnAnswer(page: Page, index: number) {
  const button = page.locator(`[data-stage-item="game.choice.${index}"]`);
  await expect(button).toBeAttached({ timeout: 15_000 });
  const box = (await button.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

for (const lang of ["en", "ru"] as const) {
  test(`${lang}: the selected second choice is on the stage, and its answers are typed there`, async ({ page }) => {
    await twoChoices(page, lang);
    // The stage shows this choice, and the note says how it got there.
    await expect(shown(page)).toContainText("Stay");
    await expect(shown(page)).toContainText("Go");
    await expect(page.getByTestId("preview-assumed")).toHaveText(words[lang].stay);
    const first = await options(page, "choice_continue");
    // Answer 2 on the stage is the second choice's answer 2.
    await typeOnAnswer(page, 1);
    // Letters typed before the field is ready are kept, at the answer's end.
    await page.keyboard.type("ne");
    await expect.poll(() => options(page, "second")).toEqual(["Stay", "Gone"]);
    await expect(anyField(page)).toBeFocused({ timeout: 15_000 });
    await expect.poll(() => fieldText(page)).toBe("Gone");
    expect(await options(page, "choice_continue")).toEqual(first);
    // Enter adds an answer that is shown and focused; letters typed straight
    // away are kept.
    await page.keyboard.press("Enter");
    await page.keyboard.type("Wait");
    await expect.poll(() => options(page, "second")).toEqual(["Stay", "Gone", "Wait"]);
    await expect(anyField(page)).toBeFocused({ timeout: 15_000 });
    await expect.poll(() => fieldText(page)).toBe("Wait");
    await expect(shown(page)).toContainText("Wait");
    expect(await options(page, "choice_continue")).toEqual(first);
  });

  test(`${lang}: after typing on a last choice, the ending's card edits the ending, not that choice`, async ({ page }) => {
    // QA D8 as found: the start scene ends with a new choice; its ending's own
    // card keeps that choice as the selected step.
    await page.addInitScript((locale) => localStorage.setItem("vn-editor-locale", locale), lang);
    await page.goto("/");
    await page.getByRole("button", { name: words[lang].open }).click();
    await page.waitForFunction(() => Boolean((window as unknown as Win).__VN_EDITOR_STORE__?.getState().sceneId));
    const start = await page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().sceneId);
    await page.evaluate((sceneId) => {
      const state = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
      state.mutateProject((project: never) => {
        const all = project as unknown as { scenes: Record<string, { steps: Step[] }> };
        const scene = all.scenes[sceneId];
        const added = [
          { type: "line", id: "added_line", text: "Abc def ghi jkl." },
          { type: "choice", id: "last", options: [{ label: "Talk on", then: "continue" }] },
        ];
        return { ...all, scenes: { ...all.scenes, [sceneId]: { ...scene, steps: [...scene.steps, ...added] } } };
      });
    }, start);
    const labels = () =>
      page.evaluate((sceneId) => {
        const scene = (window as unknown as Win).__VN_EDITOR_STORE__.getState().snapshot.project.scenes[sceneId] as unknown as {
          steps: Step[];
          exit: { options: { text: string }[] };
        };
        return { last: scene.steps.find((step) => step.id === "last")!.options!.map((o) => o.label), ending: scene.exit.options.map((o) => o.text) };
      }, start);
    const before = await labels();
    const count = await page.locator('[data-testid^="moment-col-"]').count();
    // The choice's card: its answer on the stage takes typing.
    await page.getByTestId(`moment-${count - 2}`).click();
    await expect(shown(page)).toContainText("Talk on");
    await typeOnAnswer(page, 0);
    await expect(anyField(page)).toBeFocused({ timeout: 15_000 });
    // The ending's card: the stage and the panel both show the ending's answers.
    await page.getByTestId(`moment-${count - 1}`).click();
    await expect(shown(page)).toContainText(before.ending[0]);
    await expect(shown(page)).not.toContainText("Talk on");
    // Drawn is not yet reported: until it is, the stage's answers are those of
    // the choice before, in other places.
    await expect(page.locator('[data-stage-item^="game.choice."]')).toHaveCount(before.ending.length);
    await typeOnAnswer(page, 0);
    await expect(anyField(page)).toBeFocused({ timeout: 15_000 });
    await expect(page.getByTestId("stage-answer-input-0")).toHaveValue(before.ending[0]);
    // The same ending panel as when the ending is opened from its link.
    const inspector = page.getByTestId("stage-inspector");
    await expect(inspector).toHaveAttribute("data-choice", "exit");
    await expect(inspector).toHaveAttribute("data-ending", "choice");
    await expect(inspector.getByRole("heading", { name: words[lang].ending })).toBeVisible();
    // Enter adds the next answer to the ending (after answer 1), shown and
    // focused; the choice is untouched.
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Wait");
    await expect.poll(async () => (await labels()).ending).toEqual([before.ending[0], "Wait", ...before.ending.slice(1)]);
    await expect(shown(page)).toContainText("Wait");
    await expect(anyField(page)).toBeFocused({ timeout: 15_000 });
    expect((await labels()).last).toEqual(["Talk on"]);
  });

  test(`${lang}: when a new answer can't reach the stage, its typing goes on in the panel`, async ({ page }) => {
    // A player that draws only two answer buttons.
    await twoChoices(page, lang, () => page.evaluate(() => localStorage.setItem("vn-mock-max-answers", "2")));
    await typeOnAnswer(page, 1);
    await expect(anyField(page)).toBeFocused({ timeout: 15_000 });
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Later");
    // Nothing typed is lost while the stage waits for the button...
    await expect.poll(() => options(page, "second")).toEqual(["Stay", "Go", "Later"]);
    // ...and then the answer goes on in the panel, with a note.
    await expect(page.getByTestId("stage-note")).toContainText(words[lang].inPanel);
    await expect(page.getByTestId("stage-answer-holding")).toHaveCount(0);
    // The answer's panel field has the focus, the caret at its end.
    const input = page.getByTestId("stage-answer-input-2");
    await expect(input).toBeFocused();
    await page.keyboard.type("!");
    await expect.poll(() => options(page, "second")).toEqual(["Stay", "Go", "Later!"]);
  });
}
