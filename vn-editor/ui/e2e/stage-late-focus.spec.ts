import { expect, test, type Page } from "@playwright/test";
import { addStep, answerConditionEditor, panel } from "./v2";

// #9rn8byth: a new line or choice is typed on the stage as soon as the player
// has drawn it. When the player is slow, the artist may already be working
// somewhere else: the stage must not take the focus (and the letters) back.

const TEXT = {
  en: { open: "Open demo project", create: "+ New", name: "New variable name", typed: "Found the key" },
  ru: { open: "Открыть демо-проект", create: "+ Новая", name: "Имя новой переменной", typed: "Нашла ключ" },
} as const;
type Lang = keyof typeof TEXT;

/** The player's answers wait while `__holdPlayer` is set. */
async function open(page: Page, lang: Lang) {
  await page.addInitScript((locale) => {
    localStorage.setItem("vn-editor-locale", locale);
    if (window !== window.top) return;
    const held: MessageEvent[] = [];
    const win = window as unknown as { __holdPlayer: (on: boolean) => void };
    let holding = false;
    const again = new WeakSet<Event>();
    window.addEventListener("message", (event) => {
      if (!holding || again.has(event)) return;
      event.stopImmediatePropagation();
      held.push(event);
    }, true);
    win.__holdPlayer = (on) => {
      holding = on;
      if (on) return;
      for (const event of held.splice(0)) {
        const copy = new MessageEvent("message", { data: event.data, origin: event.origin, source: event.source, ports: [...event.ports] });
        again.add(copy);
        window.dispatchEvent(copy);
      }
    };
  }, lang);
  await page.goto("/");
  await page.getByRole("button", { name: TEXT[lang].open }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await expect(page.getByTestId("story-stage")).toHaveAttribute("data-stage-mode", "live", { timeout: 30_000 });
}
const hold = (page: Page, on: boolean) => page.evaluate((value) => (window as unknown as { __holdPlayer: (on: boolean) => void }).__holdPlayer(value), on);
const firstAnswer = (page: Page) =>
  page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().snapshot.project.scenes.rooftop.steps.find((step: any) => step.type === "choice").options[0].label as string);
const newLine = (page: Page) =>
  page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().snapshot.project.scenes.rooftop.steps.filter((step: any) => step.type === "line").at(-1).text as string);
/** Only what the artist clicks to add a step (`addStep` also opens its card). */
async function insert(page: Page, type: string) {
  await page.locator(".v2-new-moment").click();
  await page.getByTestId(`moment-add-type-${type}`).click();
}
const sceneName = (page: Page) => page.locator('input[value^="Rooftop"]').first();
const answerField = (page: Page) => page.locator('[data-testid="stage-answer-text"][data-ready] .stage-text-field, [data-testid="stage-answer-field"]');
const answerDrawn = (page: Page) => expect(page.locator('[data-stage-item="game.choice.0"]')).toBeAttached({ timeout: 15_000 });

for (const lang of ["en", "ru"] as const) {
  const words = TEXT[lang];

  test(`${lang}: "+ New" opened before the player drew the choice keeps the focus and the whole name`, async ({ page }) => {
    await open(page, lang);
    await hold(page, true);
    await addStep(page, "choice");
    const before = await firstAnswer(page);
    const editor = await answerConditionEditor(page, 0);
    await editor.getByRole("button", { name: words.create, exact: true }).click();
    const name = editor.getByLabel(words.name);
    await expect(name).toBeFocused();
    await page.keyboard.type(words.typed.slice(0, 4));
    await hold(page, false);
    await answerDrawn(page);
    await page.keyboard.type(words.typed.slice(4), { delay: 60 });
    await expect(name).toHaveValue(words.typed);
    await expect(name).toBeFocused();
    expect(await firstAnswer(page)).toBe(before);
  });

  test(`${lang}: another field of the panel keeps the focus`, async ({ page }) => {
    await open(page, lang);
    await hold(page, true);
    await addStep(page, "choice");
    const inPanel = panel(page).getByTestId("stage-answer-input-0");
    await inPanel.click();
    await expect(inPanel).toBeFocused();
    await hold(page, false);
    await answerDrawn(page);
    await page.keyboard.press("End");
    await page.keyboard.type("-abc", { delay: 60 });
    await expect(inPanel).toBeFocused();
    await expect(inPanel).toHaveValue(/-abc$/);
    await expect(answerField(page)).toHaveCount(0);
  });

  test(`${lang}: untouched, the first answer still takes the focus`, async ({ page }) => {
    await open(page, lang);
    await hold(page, true);
    await insert(page, "choice");
    // Choosing the new card again is not leaving it.
    await page.locator(".v2-moment-card.active").click();
    await hold(page, false);
    await expect(answerField(page)).toBeFocused({ timeout: 15_000 });
    await page.keyboard.type(words.typed);
    await expect.poll(() => firstAnswer(page)).toBe(words.typed);
  });

  test(`${lang}: a new line doesn't take the focus from another field either`, async ({ page }) => {
    await open(page, lang);
    await hold(page, true);
    await insert(page, "line");
    const title = sceneName(page);
    await title.click();
    await page.keyboard.press("End");
    await hold(page, false);
    await expect(page.locator('[data-stage-item="game.dialogue.text"]')).toBeAttached({ timeout: 15_000 });
    await page.keyboard.type(" sky", { delay: 60 });
    await expect(title).toHaveValue("Rooftop sky");
    await expect(title).toBeFocused();
    await expect(page.getByTestId("stage-text")).toHaveCount(0);
    expect(await newLine(page)).toBe("");
  });

  test(`${lang}: untouched, a new line still takes the focus`, async ({ page }) => {
    await open(page, lang);
    await hold(page, true);
    await insert(page, "line");
    await hold(page, false);
    await expect(page.locator(".stage-text-field")).toBeFocused({ timeout: 15_000 });
    await page.keyboard.type(words.typed);
    await expect.poll(() => newLine(page)).toBe(words.typed);
  });

  test(`${lang}: letters typed after Enter stay in their line when the artist goes to another field`, async ({ page }) => {
    await open(page, lang);
    await insert(page, "line");
    await expect(page.locator(".stage-text-field")).toBeFocused({ timeout: 15_000 });
    await page.keyboard.type("One");
    await hold(page, true);
    await page.keyboard.press("Enter");
    await page.keyboard.type(words.typed, { delay: 0 });
    const title = sceneName(page);
    await title.click();
    await hold(page, false);
    await expect.poll(() => newLine(page)).toBe(words.typed);
    await expect(title).toBeFocused();
  });
}
