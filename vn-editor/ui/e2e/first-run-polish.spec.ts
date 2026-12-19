// First-run polish (#ns9fqdp9, reports/qa-first-run-v2): the items @designer
// decided in the task thread. Each runs in English and Russian.
import { expect, test, type Page } from "@playwright/test";

type Lang = "en" | "ru";
const LANGS: Lang[] = ["en", "ru"];

async function newProject(page: Page, lang: Lang, title: string) {
  await page.addInitScript((locale) => localStorage.setItem("vn-editor-locale", locale), lang);
  await page.goto("/");
  await page.getByTestId("welcome-new-empty").click();
  await expect(page.getByTestId("welcome-parent")).not.toHaveValue("");
  await page.getByTestId("welcome-title").fill(title);
}

const state = (page: Page) => page.evaluate(() => {
  const s = (window as any).__VN_EDITOR_STORE__.getState();
  return { theme: s.snapshot?.theme ?? null, scenes: s.snapshot?.project.scenes ?? {} };
});

for (const lang of LANGS) {
  test(`D1: a new project's game words are in the editor's language (${lang})`, async ({ page }) => {
    await newProject(page, lang, lang === "ru" ? "Моя новелла" : "My novel");
    await expect(page.getByTestId("welcome-lang-note")).toHaveText(
      lang === "ru"
        ? "Тексты меню игры будут на русском. Их можно поменять в «Все настройки»."
        : "The game's menu texts will be in English. You can change them in “All settings”.",
    );
    await page.getByRole("button", { name: lang === "ru" ? "Создать" : "Create" }).click();
    await expect(page.getByTestId("welcome-start-tutorial")).toHaveCount(0);
    const { theme, scenes } = await state(page);
    expect(scenes.start.title).toBe(lang === "ru" ? "Начало" : "Start");
    // The title's subtitle starts empty: the project title already stands above it.
    expect(theme.strings.title.subtitle).toBe("");
    if (lang === "ru") {
      expect(theme.strings.menu.new_game).toBe("Новая игра");
      expect(theme.strings.headings.the_end).toBe("Конец");
      expect(theme.strings.hints.end).toBe("Клик или Enter — вернуться в меню");
      expect(theme.strings.settings.text_speed).toBe("Скорость текста");
    } else {
      // English keeps the built-in words, written as defaults (omitted).
      expect(theme.strings.menu?.new_game).toBeUndefined();
    }
  });
}
