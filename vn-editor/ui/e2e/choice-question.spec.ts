// #6urume4n: the line a choice answers stays beside the answers. It is turned
// on where the answers are set up, stands on the stage at a choice, and leads
// to its own moment, where its words are typed.
import { expect, test, type Page } from "@playwright/test";
import { showMoments } from "./v2";

type Step = { id: string; type: string; presentation?: string };
type Store = {
  getState(): {
    sceneId: string;
    selectScene(id: string): void;
    undo(): void;
    snapshot: { theme: { choices?: { keep_last_line?: boolean } }; project: { scenes: Record<string, { steps: Step[] }> } };
    mutateProject(f: (p: never) => unknown): void;
  };
};
type Win = { __VN_EDITOR_STORE__: Store };

const words = {
  en: {
    open: "Open demo project",
    setting: "Show the line while choosing",
    tip: (n: number) => `Line from moment ${n}. Click to go to it.`,
  },
  ru: {
    open: "Открыть демо-проект",
    setting: "Показывать реплику во время выбора",
    tip: (n: number) => `Реплика из момента ${n}. Нажмите, чтобы перейти к ней.`,
  },
} as const;

/** The "talk" scene with its first choice selected. */
async function openChoice(page: Page, lang: "en" | "ru") {
  await page.addInitScript((locale) => localStorage.setItem("vn-editor-locale", locale), lang);
  await page.goto("/");
  await page.getByRole("button", { name: words[lang].open }).click();
  await page.waitForFunction(() => Boolean((window as unknown as Win).__VN_EDITOR_STORE__?.getState().sceneId));
  await page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().selectScene("talk"));
  await showMoments(page);
  await page.locator('[data-testid^="moment-col-"]').filter({ hasText: /2 (answers|ответа)/ }).first().click();
  await expect(page.locator('[data-stage-item="game.choices"]')).toBeAttached({ timeout: 15_000 });
}

const keeps = (page: Page) =>
  page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().snapshot.theme.choices?.keep_last_line ?? false);

for (const lang of ["en", "ru"] as const) {
  test(`the line stays beside the answers and leads to its moment (${lang})`, async ({ page }) => {
    await openChoice(page, lang);
    const question = page.getByTestId("stage-question");
    await expect(question).toHaveCount(0);

    await page.locator('[data-stage-item="game.choices"]').focus();
    const setting = page.getByTestId("inspector-setting-choices.keep_last_line");
    await expect(setting).toContainText(words[lang].setting);
    await setting.getByRole("switch").or(setting.getByRole("checkbox")).click();
    await expect.poll(() => keeps(page)).toBe(true);
    await expect(question).toBeVisible();

    // The line right before the choice, in the moment it is in.
    const strip = page.locator('[data-testid^="moment-col-"]');
    const at = await strip.evaluateAll((all) => all.findIndex((one) => /2 (answers|ответа)/.test(one.textContent ?? "")));
    expect(at).toBeGreaterThan(0);
    await expect(question).toHaveAttribute("title", words[lang].tip(at));
    await question.hover();
    // The frame shows it can be clicked, the words under it stay readable.
    await expect(question).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(question).toHaveCSS("border-top-color", "rgba(91, 182, 255, 0.9)");
    // Nothing under the box is pointed at.
    await expect(page.getByTestId("stage-hover")).toHaveCount(0);
    await question.click();
    await expect(question).toHaveCount(0);
    await expect(page.locator('[data-stage-item="game.dialogue.text"]')).toBeAttached();

    // Undo takes it off again.
    await strip.nth(at).click();
    await expect(question).toBeVisible();
    await page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().undo());
    await expect.poll(() => keeps(page)).toBe(false);
    await expect(question).toHaveCount(0);
  });
}
