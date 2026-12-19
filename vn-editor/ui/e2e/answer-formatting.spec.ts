import { expect, test, type Page } from "@playwright/test";
import { panel, selectStepByText } from "./v2";

const TEXT = {
  en: { open: "Open demo project", bold: "Bold", more: "More", shake: "Shake", pause: "Pause before the next word", speed: "Typing speed", selected: "Selected words", undo: "Undo" },
  ru: { open: "Открыть демо-проект", bold: "Жирный", more: "Ещё", shake: "Дрожат", pause: "Пауза перед следующим словом", speed: "Скорость печати", selected: "Выделенные слова", undo: "Отменить" },
} as const;

async function openStepChoice(page: Page, locale: "en" | "ru") {
  await page.addInitScript((l) => localStorage.setItem("vn-editor-locale", l), locale);
  await page.goto("/");
  await page.getByRole("button", { name: TEXT[locale].open }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Talking with Anna/ }).click();
  await selectStepByText(page, locale === "ru" ? /вариант/i : /option/i);
  await expect(page.getByTestId("story-stage")).toHaveAttribute("data-stage-mode", "live", { timeout: 30_000 });
  await expect(page.locator('[data-stage-item="game.choice.0"]')).toBeAttached({ timeout: 15_000 });
  await expect(panel(page)).toHaveAttribute("data-choice", "step");
}

const optionText = (page: Page) =>
  page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    const talk = store.snapshot.project.scenes.talk;
    return (talk.steps.find((step: any) => step.type === "choice").options[0].label) as string;
  });

for (const locale of ["en", "ru"] as const) {
  const text = TEXT[locale];

  test(`formatting an answer on the stage: the bar has no pause or typing speed, Bold wraps the word and Undo is one step (${locale})`, async ({ page }) => {
    await openStepChoice(page, locale);
    const button = (await page.locator('[data-stage-item="game.choice.0"]').boundingBox())!;
    await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
    const field = page.locator(".stage-text-field");
    await expect(field).toBeFocused();
    await expect(field).toHaveText("Ask about school");
    await page.keyboard.press("Home");
    for (let i = 0; i < 3; i += 1) await page.keyboard.press("Shift+ArrowRight");
    const bar = page.getByTestId("stage-format-bar");
    await expect(bar).toBeVisible();
    await bar.getByRole("button", { name: text.more }).click();
    const more = page.getByTestId("stage-format-more");
    await expect(more.getByRole("group", { name: text.speed })).toHaveCount(0);
    await expect(more.getByRole("slider", { name: text.pause })).toHaveCount(0);
    await expect(more.getByRole("radio", { name: text.shake })).toBeVisible();
    await bar.getByRole("button", { name: text.bold }).click();
    await expect.poll(() => optionText(page)).toBe("{b}Ask{/b} about school");
    await expect(field).toHaveText("Ask about school");
    await page.getByTestId("history-undo").click();
    await expect.poll(() => optionText(page)).toBe("Ask about school");
    // Ctrl/Cmd+B toggles bold on the selection in the stage field too.
    await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
    await expect(field).toBeFocused();
    await page.keyboard.press("Home");
    for (let i = 0; i < 3; i += 1) await page.keyboard.press("Shift+ArrowRight");
    await page.keyboard.press("Control+b");
    await expect.poll(() => optionText(page)).toBe("{b}Ask{/b} about school");
    await page.keyboard.press("Control+b");
    await expect.poll(() => optionText(page)).toBe("Ask about school");
  });

  test(`formatting an answer in the panel: fields show letters without tags, Bold wraps the selection and Undo is one step (${locale})`, async ({ page }) => {
    await openStepChoice(page, locale);
    const input = page.getByTestId("stage-answer-input-0");
    await input.click();
    await page.keyboard.press("Home");
    for (let i = 0; i < 3; i += 1) await page.keyboard.press("Shift+ArrowRight");
    const format = panel(page).getByTestId("stage-format-panel");
    await expect(format).toBeVisible();
    await expect(format.locator(".stage-format-title")).toHaveText(text.selected);
    await expect(format.getByRole("group", { name: text.speed })).toHaveCount(0);
    await expect(format.getByRole("slider", { name: text.pause })).toHaveCount(0);
    await format.getByRole("button", { name: text.bold }).click();
    await expect.poll(() => optionText(page)).toBe("{b}Ask{/b} about school");
    await expect(input).toHaveValue("Ask about school");
    const player = page.frameLocator('iframe[data-testid="preview-frame"]');
    const bold = player.locator("#still-choices .rich-run").first();
    await expect(bold).toHaveText("Ask");
    await expect(bold).toHaveCSS("font-weight", "700");
    await page.getByTestId("history-undo").click();
    await expect.poll(() => optionText(page)).toBe("Ask about school");
    await expect(input).toHaveValue("Ask about school");
  });

  test(`Russian layout Ctrl+B (key и, code KeyB) bolds the selected answer word (${locale})`, async ({ page }) => {
    await openStepChoice(page, locale);
    const input = page.getByTestId("stage-answer-input-0");
    await input.click();
    await page.keyboard.press("Home");
    for (let i = 0; i < 3; i += 1) await page.keyboard.press("Shift+ArrowRight");
    const pressRu = () => page.evaluate(() => {
      (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent("keydown", {
        key: "и", code: "KeyB", ctrlKey: true, bubbles: true, cancelable: true,
      }));
    });
    await pressRu();
    await expect.poll(() => optionText(page)).toBe("{b}Ask{/b} about school");
    await expect(input).toHaveValue("Ask about school");
    await pressRu();
    await expect.poll(() => optionText(page)).toBe("Ask about school");
  });

  test(`editing markup in the panel keeps the tags (${locale})`, async ({ page }) => {
    await openStepChoice(page, locale);
    const markup = locale === "ru" ? "Иди {b}домой{/b}" : "Go {b}home{/b}";
    await page.evaluate((value) => {
      const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
      store.mutateProject((project: any) => {
        const talk = project.scenes.talk;
        const steps = talk.steps.map((step: any) =>
          step.type === "choice"
            ? { ...step, options: step.options.map((option: any, index: number) => (index === 0 ? { ...option, label: value } : option)) }
            : step,
        );
        return { ...project, scenes: { ...project.scenes, talk: { ...talk, steps } } };
      });
    }, markup);
    const input = page.getByTestId("stage-answer-input-0");
    await expect(input).toHaveValue(locale === "ru" ? "Иди домой" : "Go home");
    await input.click();
    await page.keyboard.press("End");
    await page.keyboard.type(" now");
    await expect.poll(() => optionText(page)).toBe(locale === "ru" ? "Иди {b}домой{/b} now" : "Go {b}home{/b} now");
    const player = page.frameLocator('iframe[data-testid="preview-frame"]');
    const bold = player.locator("#still-choices .rich-run").filter({ hasText: locale === "ru" ? "домой" : "home" });
    await expect(bold).toHaveCSS("font-weight", "700");
  });
}
