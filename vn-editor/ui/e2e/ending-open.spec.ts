// #uda4n6az (from #h3zr6gdq): however the scene's ending is opened (its link
// on the strip, or Problems → "Open this moment"), its card is selected too,
// so the stage, the panel and Enter all act on the ending.
import { expect, test, type Page } from "@playwright/test";

type Locale = "en" | "ru";
type Win = { __VN_EDITOR_STORE__: { getState(): any } };

const TEXT = {
  en: { open: "Open demo project", ending: "How it ends", fix: "Open this moment" },
  ru: { open: "Открыть демо-проект", ending: "Как заканчивается сцена", fix: "Открыть этот момент" },
} as const;

async function openDemo(page: Page, locale: Locale) {
  await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
  await page.goto("/");
  await page.getByRole("button", { name: TEXT[locale].open }).click();
  await expect(page.getByTestId("moment-strip")).toBeVisible();
  await expect(page.getByTestId("story-stage")).toHaveAttribute("data-stage-mode", "live", { timeout: 30_000 });
}

const endingTexts = (page: Page) =>
  page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().snapshot.project.scenes.rooftop.exit.options.map((o: { text: string }) => o.text));
const shown = (page: Page) => page.frameLocator('iframe[data-testid="preview-frame"]').locator("#still-choices");

/** The ending's card is the selected one, and the stage, the panel and Enter act on the ending. */
async function actsOnTheEnding(page: Page, locale: Locale) {
  const cards = page.locator('[data-testid^="moment-col-"]');
  const last = (await cards.count()) - 1;
  await expect(page.getByTestId(`moment-${last}`)).toHaveClass(/\bactive\b/);
  await expect(page.locator(".v2-moment-card.active")).toHaveCount(1);
  const inspector = page.getByTestId("stage-inspector");
  await expect(inspector).toHaveAttribute("data-choice", "exit");
  await expect(inspector.getByRole("heading", { name: TEXT[locale].ending })).toBeVisible();
  const before = await endingTexts(page);
  await expect(shown(page)).toContainText(before[0]);
  const button = page.locator('[data-stage-item="game.choice.0"]');
  await expect(button).toBeAttached({ timeout: 15_000 });
  const box = (await button.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator('[data-testid="stage-answer-text"][data-ready] .stage-text-field, [data-testid="stage-answer-field"]')).toBeFocused({ timeout: 15_000 });
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Wait");
  await expect.poll(() => endingTexts(page)).toEqual([before[0], "Wait", ...before.slice(1)]);
  await expect(shown(page)).toContainText("Wait");
}

for (const locale of ["en", "ru"] as const) {
  test(`the ending's link selects the ending's card (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    await page.getByTestId("moment-0").click();
    await expect(page.getByTestId("moment-0")).toHaveClass(/\bactive\b/);
    await page.getByTestId("moment-ending").click();
    await actsOnTheEnding(page, locale);
  });

  test(`Problems → "Open this moment" on the ending selects the ending's card (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    await page.getByTestId("moment-0").click();
    await page.evaluate(async () => {
      const store = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
      store.mutateProject((project: any) => {
        const rooftop = project.scenes.rooftop;
        const options = rooftop.exit.options.map((option: any, index: number) =>
          index === 1 ? { ...option, condition: { all: [{ variable: "missing", op: "eq", value: true }] } } : option,
        );
        return { ...project, scenes: { ...project.scenes, rooftop: { ...rooftop, exit: { ...rooftop.exit, options } } } };
      });
      await store.validateNow();
    });
    await page.locator(".rail").getByRole("button", { name: /Problems|Проблемы/ }).click();
    const card = page.getByTestId("problem-card").filter({ hasText: /missing/ }).first();
    await card.locator(".v2-problem-main").click();
    await card.getByTestId("problem-action").click();
    await expect(page.getByTestId("stage-inspector")).toHaveAttribute("data-choice", "exit");
    // Back on the scene (the Problems list keeps the strip without a selection).
    await page.locator(".rail").getByRole("button", { name: /^(Scenes|Сцены)$/ }).click();
    const last = (await page.locator('[data-testid^="moment-col-"]').count()) - 1;
    await expect(page.getByTestId(`moment-${last}`)).toHaveClass(/\bactive\b/);
    // The preview waits for the error to be fixed; then it shows the ending.
    await page.evaluate(async () => {
      const store = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
      store.mutateProject((project: any) => {
        const rooftop = project.scenes.rooftop;
        const options = rooftop.exit.options.map(({ condition: _gone, ...option }: any) => option);
        return { ...project, scenes: { ...project.scenes, rooftop: { ...rooftop, exit: { ...rooftop.exit, options } } } };
      });
      await store.validateNow();
    });
    await expect(page.getByTestId("story-stage")).toHaveAttribute("data-stage-mode", "live", { timeout: 30_000 });
    await actsOnTheEnding(page, locale);
  });
}
