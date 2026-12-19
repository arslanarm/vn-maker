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

for (const lang of LANGS) {
  test(`N2: after a style, the old theme's frames stay off the shelf and sit under Game look in the Library (${lang})`, async ({ page }) => {
    await page.addInitScript((locale) => localStorage.setItem("vn-editor-locale", locale), lang);
    await page.goto("/");
    await page.getByTestId("welcome-start-tutorial").click();
    const shelf = page.getByTestId("stage-shelf");
    const button = shelf.locator('[data-shelf-item="picture:assets/images/theme_button.png"]');
    // The tutorial's theme uses its button frames: never on the shelf.
    await page.getByTestId("tutorial-step-swap_background").locator("button.tutorial-step").click();
    await page.getByTestId("tutorial-show-swap_background").click();
    await expect(shelf.locator('[data-shelf-item="picture:assets/images/bg_hallway.png"]')).toBeVisible();
    await expect(button).toHaveCount(0);
    // A style replaces that theme; the frames still don't spill onto the shelf.
    await page.getByTestId("tutorial-step-apply_style").locator("button.tutorial-step").click();
    await page.getByTestId("tutorial-show-apply_style").click();
    await page.getByTestId("style-card-paper").locator("button.style-card-main").click();
    await page.getByTestId("style-apply").click();
    await expect(page.getByTestId("tutorial-step-apply_style")).toHaveAttribute("data-done", "1");
    await page.getByTestId("tutorial-step-swap_background").locator("button.tutorial-step").click();
    await page.getByTestId("tutorial-show-swap_background").click();
    await expect(shelf.locator('[data-shelf-item="picture:assets/images/bg_hallway.png"]')).toBeVisible();
    await expect(shelf.locator('[data-shelf-item^="picture:assets/images/theme_"]')).toHaveCount(0);
    // The Library keeps them, after the artist's own pictures, in their own group.
    await page.locator(".rail").getByRole("button", { name: lang === "ru" ? "Библиотека" : "Library", exact: true }).click();
    await page.getByTestId("library-tab-pictures").click();
    const look = page.getByTestId("library-game-look");
    await expect(look.getByRole("heading")).toHaveText(lang === "ru" ? "Оформление игры" : "Game look");
    await expect(look.locator('[data-asset-path="assets/images/theme_button.png"]')).toBeVisible();
    await expect(page.locator('.library-asset-grid:not(.library-game-look *) [data-asset-path="assets/images/theme_button.png"]')).toHaveCount(0);
  });
}

for (const lang of LANGS) {
  test(`nit 3: Problems and the Library's "Used:" name a place the same way, by the strip's moment (${lang})`, async ({ page }) => {
    const ru = lang === "ru";
    await page.addInitScript((locale) => localStorage.setItem("vn-editor-locale", locale), lang);
    await page.goto("/");
    await page.getByRole("button", { name: ru ? "Открыть демо-проект" : "Open demo project" }).click();
    const place = ru ? "Rooftop › момент 1: фон" : "Rooftop › moment 1: background";
    // The Library's card of the rooftop picture.
    await page.locator(".rail").getByRole("button", { name: ru ? "Библиотека" : "Library", exact: true }).click();
    await page.getByTestId("library-tab-backgrounds").click();
    await page.locator('[data-asset-path="assets/images/bg_rooftop.png"] .asset-card-pick').click();
    await expect(page.locator(".library-usage li").first()).toHaveText(place);
    // Problems, once that background's file is missing.
    await page.evaluate(async () => {
      const store = (window as any).__VN_EDITOR_STORE__.getState();
      store.mutateProject((project: any) => {
        const rooftop = project.scenes.rooftop;
        const steps = rooftop.steps.map((step: any, index: number) => (index === 0 ? { ...step, asset: "assets/images/nope.png" } : step));
        return { ...project, scenes: { ...project.scenes, rooftop: { ...rooftop, steps } } };
      });
      await store.validateNow();
    });
    await page.locator(".rail").getByRole("button", { name: /Problems|Проблемы/ }).click();
    const card = page.getByTestId("problem-card").filter({ hasText: "nope" }).first();
    await expect(card.locator(".v2-problem-place")).toHaveText(new RegExp(`^${place.replace(/[›]/g, "\\$&")}`));
  });
}

for (const lang of LANGS) {
  test(`a new variable: its Name is focused, a quiet note with Undo, no banner (${lang})`, async ({ page }) => {
    const ru = lang === "ru";
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.addInitScript((locale) => localStorage.setItem("vn-editor-locale", locale), lang);
    await page.goto("/");
    await page.getByRole("button", { name: ru ? "Открыть демо-проект" : "Open demo project" }).click();
    await page.locator(".rail").getByRole("button", { name: ru ? "Проект" : "Project", exact: true }).click();
    const count = () => page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().snapshot.project.meta.variables.length);
    const before = await count();
    await page.getByRole("button", { name: ru ? "+ Новая переменная" : "+ New variable" }).click();
    await expect.poll(count).toBe(before + 1);
    const id = await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().snapshot.project.meta.variables.at(-1).id);
    await expect(page.locator(".variable-row").last().locator("input").first()).toBeFocused();
    const note = page.getByTestId("variable-added-note");
    await expect(note).toContainText(ru ? `Добавлена переменная ${id}.` : `Variable ${id} added.`);
    await expect(page.locator(".project-screen > .notice")).toHaveCount(0);
    await note.getByRole("button", { name: ru ? "Отменить" : "Undo" }).click();
    await expect.poll(count).toBe(before);
    await expect(note).toHaveCount(0);
  });
}

test("strip pictures follow a new background and a theme change", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  const still = page.getByTestId("moment-0").locator(".v2-moment-still");
  await expect(still).toHaveAttribute("data-still", "1");
  const src = () => still.locator("img").getAttribute("src");
  const first = await src();
  // Another picture behind the first moment.
  await page.evaluate(() => {
    const store = (window as any).__VN_EDITOR_STORE__.getState();
    store.mutateProject((project: any) => {
      const scene = project.scenes[store.sceneId];
      const at = scene.steps.findIndex((step: any) => step.type === "background");
      const steps = scene.steps.map((step: any, index: number) => (index === at ? { ...step, asset: "assets/images/bg_hallway.png" } : step));
      return { ...project, scenes: { ...project.scenes, [scene.id]: { ...scene, steps } } };
    });
  });
  await expect.poll(src).not.toBe(first);
  const second = await src();
  // A theme change (the dialogue box colour) redraws it too.
  await page.evaluate(() => {
    const store = (window as any).__VN_EDITOR_STORE__.getState();
    const theme = structuredClone(store.snapshot.theme ?? {});
    theme.dialogue = { ...theme.dialogue, box: { ...theme.dialogue?.box, color: "#ff00ff" } };
    store.updateTheme(theme);
  });
  await expect.poll(src).not.toBe(second);
});
