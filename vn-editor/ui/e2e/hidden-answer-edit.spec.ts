// #pgk9hyws: when a condition hides an earlier answer, the buttons on the stage
// are fewer than the answers. Typing, Enter and Delete on a button must change
// the answer drawn on it, never the hidden one. Since #chg7frkn the player draws
// every answer on the editing frame; this is a template from before that.
import { expect, test, type Page } from "@playwright/test";

type Lang = "en" | "ru";
type Home = "step" | "exit";
type Win = { __VN_EDITOR_STORE__: { getState: () => any } };

const LONG = "Привет! Давно не виделись, как ты поживаешь?";
const words = {
  en: { open: "Open demo project", answer: (n: number) => `Answer ${n}`, removed: (text: string) => `Answer “${text}” removed.`, removedNumber: (n: number) => `Answer ${n} removed.`, undo: "Undo" },
  ru: { open: "Открыть демо-проект", answer: (n: number) => `Ответ ${n}`, removed: (text: string) => `Ответ «${text}» убран.`, removedNumber: (n: number) => `Ответ ${n} убран.`, undo: "Отменить" },
} as const;

/** Rooftop with a choice (its own step, or the scene's end) of three answers;
 * the first one is hidden by a condition. */
async function hiddenFirst(page: Page, lang: Lang, home: Home, second = "Second") {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript((locale) => {
    localStorage.setItem("vn-editor-locale", locale);
    localStorage.setItem("vn-mock-no-all-answers", "1");
  }, lang);
  await page.goto("/");
  await page.getByRole("button", { name: words[lang].open }).click();
  await page.waitForFunction(() => Boolean((window as unknown as Win).__VN_EDITOR_STORE__?.getState().sceneId));
  await page.evaluate(({ home, second }) => {
    const state = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    state.selectScene("rooftop");
    state.mutateProject((project: any) => {
      const rooftop = project.scenes.rooftop;
      const condition = { all: [{ variable: "found_key", op: "eq", value: true }] };
      const labels = ["Hidden", second, "Third"];
      const next = home === "exit"
        ? { ...rooftop, exit: { type: "choice", options: labels.map((text, at) => ({ text, target: "hallway", ...(at ? {} : { condition }) })) } }
        : { ...rooftop, steps: [...rooftop.steps, { type: "choice", id: "pick", options: labels.map((label, at) => ({ label, then: "continue", ...(at ? {} : { condition }) })) }] };
      const variables = [...(project.meta.variables ?? []), { id: "found_key", name: "Found key", kind: "bool", default: false }];
      return { ...project, meta: { ...project.meta, variables }, scenes: { ...project.scenes, rooftop: next } };
    });
  }, { home, second });
  // The choice step's card is before the ending's own card.
  const cards = page.locator('[data-testid^="moment-col-"]');
  const ends = await page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().snapshot.project.scenes.rooftop.exit.type === "choice");
  const at = (await cards.count()) - (home === "step" && ends ? 2 : 1);
  await page.getByTestId(`moment-${at}`).click();
  const shown = page.frameLocator('iframe[data-testid="preview-frame"]').locator("#still-choices > div");
  await expect(shown).toHaveText([second, "Third"], { timeout: 15_000 });
}

const labels = (page: Page, home: Home) =>
  page.evaluate((home) => {
    const rooftop = (window as unknown as Win).__VN_EDITOR_STORE__.getState().snapshot.project.scenes.rooftop;
    return home === "exit"
      ? rooftop.exit.options.map((option: any) => option.text)
      : rooftop.steps.find((step: any) => step.id === "pick").options.map((option: any) => option.label);
  }, home) as Promise<string[]>;
const field = (page: Page) =>
  page.locator('[data-testid="stage-answer-text"][data-ready] .stage-text-field, [data-testid="stage-answer-field"]');

/** Click the button that the player draws in this place. */
async function clickButton(page: Page, place: number) {
  await expect(page.locator('[data-stage-item^="game.choice."]')).toHaveCount(2, { timeout: 15_000 });
  const button = page.frameLocator('iframe[data-testid="preview-frame"]').locator("#still-choices > div").nth(place);
  const box = (await button.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

for (const lang of ["en", "ru"] as const) {
  for (const home of ["step", "exit"] as const) {
    test(`${lang}, ${home}: typing and Enter on a button edit the answer drawn on it`, async ({ page }) => {
      await hiddenFirst(page, lang, home);
      await clickButton(page, 0);
      await expect(field(page)).toBeFocused({ timeout: 15_000 });
      // The frame and the tags name answer 2; nothing on the stage is answer 1.
      await expect(page.getByTestId("stage-selected")).toHaveText(words[lang].answer(2));
      await expect(page.getByTestId("stage-destination-0")).toHaveCount(0);
      await expect(page.getByTestId("stage-destination-1")).toBeVisible();
      await expect(page.locator('[data-stage-item="game.choice.0"]')).toHaveCount(0);
      // The field is on its own button, with its own words.
      const button = page.frameLocator('iframe[data-testid="preview-frame"]').locator("#still-choices > div").first();
      const [over, under] = [(await field(page).boundingBox())!, (await button.boundingBox())!];
      expect(over.y + over.height / 2).toBeGreaterThan(under.y);
      expect(over.y + over.height / 2).toBeLessThan(under.y + under.height);
      await page.keyboard.press("End");
      await page.keyboard.type("!");
      await expect.poll(() => labels(page, home)).toEqual(["Hidden", "Second!", "Third"]);
      await page.keyboard.press("Enter");
      await page.keyboard.type("New");
      await expect.poll(() => labels(page, home)).toEqual(["Hidden", "Second!", "New", "Third"]);
    });

    test(`${lang}, ${home}: Delete removes the answer drawn on the button, and the note names it`, async ({ page }) => {
      await hiddenFirst(page, lang, home);
      await clickButton(page, 0);
      await expect(field(page)).toBeFocused({ timeout: 15_000 });
      await page.keyboard.press("Escape");
      await expect(field(page)).toHaveCount(0);
      await page.keyboard.press("Delete");
      await expect.poll(() => labels(page, home)).toEqual(["Hidden", "Third"]);
      const note = page.getByTestId("stage-note");
      await expect(note).toContainText(words[lang].removed("Second"));
      await note.getByRole("button", { name: words[lang].undo }).click();
      await expect.poll(() => labels(page, home)).toEqual(["Hidden", "Second", "Third"]);
    });
  }

  test(`${lang}: an answer left without words goes, and the note gives its number in the choice`, async ({ page }) => {
    await hiddenFirst(page, lang, "step");
    await clickButton(page, 0);
    await expect(field(page)).toBeFocused({ timeout: 15_000 });
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Backspace");
    await expect.poll(() => labels(page, "step")).toEqual(["Hidden", "", "Third"]);
    await page.keyboard.press("Escape");
    await expect.poll(() => labels(page, "step")).toEqual(["Hidden", "Third"]);
    await expect(page.getByTestId("stage-note")).toContainText(words[lang].removedNumber(2));
  });

  test(`${lang}: the note cuts a long answer at a word, the tooltip has all of it`, async ({ page }) => {
    await hiddenFirst(page, lang, "step", LONG);
    await clickButton(page, 0);
    await expect(field(page)).toBeFocused({ timeout: 15_000 });
    await page.keyboard.press("Escape");
    await expect(field(page)).toHaveCount(0);
    await page.keyboard.press("Delete");
    const note = page.getByTestId("stage-note");
    await expect(note).toContainText(words[lang].removed("Привет! Давно не виделись, как…"));
    await expect(note).toHaveAttribute("title", LONG);
  });
}
