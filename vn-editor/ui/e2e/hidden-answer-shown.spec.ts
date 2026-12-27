// #chg7frkn: while the artist edits, a choice shows every answer in its own
// place. One that its condition hides from the player is dimmed and says so; it
// is selected, typed and removed like any other, and the answers below stay put.
import { expect, test, type Page } from "@playwright/test";

type Lang = "en" | "ru";
type Home = "step" | "exit";
type Win = { __VN_EDITOR_STORE__: { getState: () => any } };
type Setup = { home: Home; needsKey: boolean[]; found?: boolean; name?: string; endsWithChoice?: boolean };

const words = {
  en: { open: "Open demo project", answer: (n: number) => `Answer ${n}`, hiddenIf: (what: string) => `hidden · if ${what}`, hidden: "hidden", yes: "yes", ifTag: "if" },
  ru: { open: "Открыть демо-проект", answer: (n: number) => `Ответ ${n}`, hiddenIf: (what: string) => `скрыт · если ${what}`, hidden: "скрыт", yes: "да", ifTag: "если" },
} as const;
const LABELS = ["First", "Second", "Third"];

const buttons = (page: Page) => page.frameLocator('iframe[data-testid="preview-frame"]').locator("#still-choices > div");
const field = (page: Page) => page.locator('[data-testid="stage-answer-text"][data-ready] .stage-text-field, [data-testid="stage-answer-field"]');
const tag = (page: Page, index: number) => page.getByTestId(`stage-destination-${index}`);
const mark = (page: Page, index: number) => page.getByTestId(`stage-answer-hidden-${index}`);

/** Rooftop with a choice (its own step, or the scene's end); `needsKey` says
 * which answers are shown only when the key is found. */
async function choice(page: Page, lang: Lang, setup: Setup) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript((locale) => localStorage.setItem("vn-editor-locale", locale), lang);
  await page.goto("/");
  await page.getByRole("button", { name: words[lang].open }).click();
  await page.waitForFunction(() => Boolean((window as unknown as Win).__VN_EDITOR_STORE__?.getState().sceneId));
  await page.evaluate(({ setup, LABELS }) => {
    const state = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    state.selectScene("rooftop");
    state.mutateProject((project: any) => {
      const rooftop = project.scenes.rooftop;
      const when = (at: number) => (setup.needsKey[at] ? { condition: { all: [{ variable: "found_key", op: "eq", value: true }] } } : {});
      const steps = [...rooftop.steps];
      if (setup.found) steps.push({ type: "set", id: "found", variable: "found_key", value: true });
      if (setup.home === "step" || setup.endsWithChoice) steps.push({ type: "choice", id: "pick", options: LABELS.map((label, at) => ({ label: setup.endsWithChoice ? `Step ${label}` : label, then: "continue", ...when(at) })) });
      const exit = setup.home === "exit"
        ? { type: "choice", options: LABELS.map((text, at) => ({ text, target: "hallway", ...when(at) })) }
        : { type: "end" };
      const variables = [...(project.meta.variables ?? []), { id: "found_key", name: setup.name ?? "Key", kind: "bool", default: false }];
      return { ...project, meta: { ...project.meta, variables }, scenes: { ...project.scenes, rooftop: { ...rooftop, steps, exit } } };
    });
  }, { setup, LABELS });
  const cards = page.locator('[data-testid^="moment-col-"]');
  await expect(cards).not.toHaveCount(0);
  await page.getByTestId(`moment-${(await cards.count()) - 1}`).click();
  await expect(buttons(page)).toHaveText(LABELS, { timeout: 15_000 });
  await expect(page.locator('[data-stage-item^="game.choice."]')).toHaveCount(3, { timeout: 15_000 });
}

const labels = (page: Page, home: Home) =>
  page.evaluate((home) => {
    const rooftop = (window as unknown as Win).__VN_EDITOR_STORE__.getState().snapshot.project.scenes.rooftop;
    return home === "exit"
      ? rooftop.exit.options.map((option: any) => option.text)
      : rooftop.steps.find((step: any) => step.id === "pick").options.map((option: any) => option.label);
  }, home) as Promise<string[]>;

const removeConditions = (page: Page) =>
  page.evaluate(() => {
    const plain = ({ condition: _gone, ...option }: any) => option;
    (window as unknown as Win).__VN_EDITOR_STORE__.getState().mutateProject((project: any) => {
      const rooftop = project.scenes.rooftop;
      const steps = rooftop.steps.map((step: any) => (step.type === "choice" ? { ...step, options: step.options.map(plain) } : step));
      const exit = rooftop.exit.type === "choice" ? { ...rooftop.exit, options: rooftop.exit.options.map(plain) } : rooftop.exit;
      return { ...project, scenes: { ...project.scenes, rooftop: { ...rooftop, steps, exit } } };
    });
  });

async function click(page: Page, place: number) {
  const box = (await buttons(page).nth(place).boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

for (const lang of ["en", "ru"] as const) {
  const w = words[lang];
  for (const home of ["step", "exit"] as const) {
    test(`${lang}, ${home}: a hidden first answer stays in its place, dimmed, and is typed there`, async ({ page }) => {
      await choice(page, lang, { home, needsKey: [true, false, false] });
      const places = await Promise.all([0, 1, 2].map((at) => buttons(page).nth(at).boundingBox()));
      await expect(buttons(page).nth(0)).toHaveCSS("opacity", "0.45");
      await expect(buttons(page).nth(1)).toHaveCSS("opacity", "1");
      await expect(mark(page, 0)).toHaveCSS("border-top-style", "dashed");
      await expect(mark(page, 1)).toHaveCount(0);
      await expect(tag(page, 0).getByRole("button")).toHaveAttribute("title", new RegExp(`^${w.hiddenIf(`Key = ${w.yes}`)} → `));
      await expect(tag(page, 1)).not.toContainText(w.ifTag);

      // Answer 2 is itself: its frame, its words.
      await click(page, 1);
      await expect(page.getByTestId("stage-selected")).toHaveText(w.answer(2));
      await expect(field(page)).toBeFocused({ timeout: 15_000 });
      await page.keyboard.press("End");
      await page.keyboard.type("!");
      await expect.poll(() => labels(page, home)).toEqual(["First", "Second!", "Third"]);
      await page.keyboard.press("Escape");
      await expect(field(page)).toHaveCount(0);

      // And so is the hidden answer 1.
      await click(page, 0);
      await expect(page.getByTestId("stage-selected")).toHaveText(w.answer(1));
      await expect(field(page)).toBeFocused({ timeout: 15_000 });
      await page.keyboard.press("End");
      await page.keyboard.type("?");
      await expect.poll(() => labels(page, home)).toEqual(["First?", "Second!", "Third"]);
      await page.keyboard.press("Escape");
      await expect(field(page)).toHaveCount(0);

      // Without the condition it looks like the others, in the same place.
      await removeConditions(page);
      await expect(mark(page, 0)).toHaveCount(0, { timeout: 15_000 });
      await expect(buttons(page).nth(0)).toHaveCSS("opacity", "1");
      await expect(tag(page, 0)).not.toContainText(w.ifTag);
      expect(await Promise.all([0, 1, 2].map((at) => buttons(page).nth(at).boundingBox()))).toEqual(places);
    });

    test(`${lang}, ${home}: with every answer hidden all of them are shown and edited`, async ({ page }) => {
      await choice(page, lang, { home, needsKey: [true, true, true] });
      for (const at of [0, 1, 2]) await expect(mark(page, at)).toBeVisible();
      await click(page, 2);
      await expect(page.getByTestId("stage-selected")).toHaveText(w.answer(3));
      await expect(field(page)).toBeFocused({ timeout: 15_000 });
      await page.keyboard.press("Escape");
      await expect(field(page)).toHaveCount(0);
      await page.keyboard.press("Delete");
      await expect.poll(() => labels(page, home)).toEqual(["First", "Second"]);
    });
  }

  test(`${lang}: a condition met by the steps before looks as before`, async ({ page }) => {
    await choice(page, lang, { home: "step", needsKey: [true, false, false], found: true });
    await expect(buttons(page).nth(0)).toHaveCSS("opacity", "1");
    await expect(page.locator('[data-testid^="stage-answer-hidden-"]')).toHaveCount(0);
    await expect(tag(page, 0).locator("em")).toHaveText(w.ifTag);
  });

  test(`${lang}: the tag never covers the button or leaves the stage; its tooltip has the whole condition`, async ({ page }) => {
    const name = "Нашла ключ от старой мастерской";
    await choice(page, lang, { home: "step", needsKey: [true, false, false], name });
    const chip = tag(page, 0).getByRole("button");
    await expect(chip).toHaveAttribute("title", new RegExp(`^${w.hiddenIf(`${name} = ${w.yes}`)} → `));
    const inside = async () => {
      const [at, button, stage] = [(await chip.boundingBox())!, (await buttons(page).nth(0).boundingBox())!, (await page.getByTestId("preview-frame").boundingBox())!];
      // On whichever side it stands, it is clear of the button.
      expect(at.x >= button.x + button.width || at.x + at.width <= button.x, JSON.stringify({ at, button })).toBe(true);
      expect(at.x).toBeGreaterThanOrEqual(stage.x);
      expect(at.x + at.width).toBeLessThanOrEqual(stage.x + stage.width);
      // A tag that fits is not cut by its own edge; one with no room at all is
      // cut with "…", as any other answer's.
      expect(await chip.evaluate((node) => !node.classList.contains("fitted") || Array.from(node.children).every((part) => part.scrollWidth <= part.clientWidth + 1 || getComputedStyle(part).display === "inline"))).toBe(true);
    };
    await expect(page.getByTestId("stage-answer-hidden-if-0")).toHaveText(w.hidden);
    await inside();
    // Little room: the scene's name is whole. In Russian the arrow made way for it.
    await expect(chip).toHaveClass(/fitted/);
    await expect(chip.locator("span").last()).toHaveText(lang === "ru" ? "Продолжить здесь" : "→ Continue here");
    // More room beside the button: the condition is there, cut with "…".
    await page.setViewportSize({ width: 2700, height: 1600 });
    await expect(page.getByTestId("stage-answer-hidden-if-0")).toHaveText(w.hiddenIf("Нашла ключ от старой ма…"), { timeout: 15_000 });
    await expect(chip).toHaveClass(/fitted/);
    await inside();
  });

  test(`${lang}: an ending right after a choice step is typed as the ending`, async ({ page }) => {
    await choice(page, lang, { home: "exit", needsKey: [true, false, false], endsWithChoice: true });
    await expect(tag(page, 0).getByRole("button")).toHaveAttribute("title", new RegExp(`^${w.hiddenIf(`Key = ${w.yes}`)} → `));
    await click(page, 0);
    await expect(field(page)).toBeFocused({ timeout: 15_000 });
    await page.keyboard.press("End");
    await page.keyboard.type("!");
    await expect.poll(() => labels(page, "exit")).toEqual(["First!", "Second", "Third"]);
    expect(await labels(page, "step")).toEqual(["Step First", "Step Second", "Step Third"]);
  });
}
