// First-run polish (#ns9fqdp9, reports/qa-first-run-v2): the items @designer
// decided in the task thread. Each runs in English and Russian.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test, type Locator, type Page } from "@playwright/test";

const images = fileURLToPath(new URL("../../../examples/demo/assets/images/", import.meta.url));
const PICTURE = readFileSync(`${images}bg_rooftop.png`);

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
    // A quiet hint right under the Title field: small, muted, no blank line above.
    const note = page.getByTestId("welcome-lang-note");
    await expect(note).toHaveCSS("font-size", "11.5px");
    const field = (await page.getByTestId("welcome-title").boundingBox())!;
    const hint = (await note.boundingBox())!;
    expect(hint.y - (field.y + field.height)).toBeGreaterThanOrEqual(0);
    expect(hint.y - (field.y + field.height)).toBeLessThan(8);
    const mute = await page.evaluate(() => {
      const probe = document.createElement("span");
      probe.style.color = "var(--v2-mute)";
      document.querySelector(".v2-welcome")!.appendChild(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    });
    await expect(note).toHaveCSS("color", mute);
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
    // Swapped out by the style: "not used anywhere", with no "Used by:" heading above it.
    await look.locator('[data-asset-path="assets/images/theme_button.png"] .asset-card-pick').click();
    const usage = page.locator(".library-usage");
    await expect(usage).toHaveText(lang === "ru" ? "Нигде не используется." : "Not used anywhere.");
    await expect(usage.locator("strong")).toHaveCount(0);
    // Credits (#itrtuxc5) on the cards of both groups, and the "no licence"
    // filter keeps the game-look pictures in their group.
    const frame = look.locator('[data-asset-path="assets/images/theme_button.png"]');
    await expect(frame.getByTestId("asset-credit-badge")).toHaveCount(1);
    await expect(page.locator('[data-asset-path="assets/images/anna_neutral.png"]').getByTestId("asset-credit-badge")).toHaveCount(1);
    await page.getByTestId("library-no-licence").click();
    await expect(page.getByTestId("library-no-licence")).toHaveAttribute("aria-pressed", "true");
    await expect(look.locator('[data-asset-path="assets/images/theme_button.png"]')).toBeVisible();
    await expect(page.locator('.library-asset-grid:not(.library-game-look *) [data-asset-path="assets/images/theme_button.png"]')).toHaveCount(0);
  });
}

for (const lang of LANGS) {
  test(`N2: the title's background stays on the shelf after a moment swaps it out (${lang})`, async ({ page }) => {
    const ru = lang === "ru";
    await page.addInitScript((locale) => localStorage.setItem("vn-editor-locale", locale), lang);
    await page.goto("/");
    await page.getByRole("button", { name: ru ? "Открыть демо-проект" : "Open demo project" }).click();
    await page.waitForFunction(() => Boolean((window as any).__VN_EDITOR_STORE__?.getState().snapshot?.project.scenes.rooftop));
    const shelf = page.getByTestId("stage-shelf");
    const rooftop = shelf.locator('[data-shelf-item="picture:assets/images/bg_rooftop.png"]');
    await expect(rooftop).toBeVisible();
    // The demo's title screen uses bg_rooftop as its background; moment 1 now shows the hallway.
    expect(await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().snapshot.theme.title.background)).toBe("assets/images/bg_rooftop.png");
    await page.evaluate(() => {
      const store = (window as any).__VN_EDITOR_STORE__.getState();
      store.mutateProject((project: any) => {
        const scene = project.scenes.rooftop;
        const steps = scene.steps.map((step: any) => (step.type === "background" ? { ...step, asset: "assets/images/bg_hallway.png" } : step));
        return { ...project, scenes: { ...project.scenes, rooftop: { ...scene, steps } } };
      });
    });
    await expect.poll(() => page.evaluate(() => JSON.stringify((window as any).__VN_EDITOR_STORE__.getState().snapshot.project.scenes.rooftop.steps)))
      .not.toContain("bg_rooftop");
    await expect(rooftop).toBeVisible();
    await expect(shelf.locator('[data-shelf-item="picture:assets/images/bg_hallway.png"]')).toBeVisible();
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
    const name = page.locator(".variable-row").last().locator("input").first();
    await expect(name).toBeFocused();
    // The new row is scrolled into view.
    await expect(name).toBeInViewport({ ratio: 1 });
    const note = page.getByTestId("variable-added-note");
    await expect(note).toContainText(ru ? `Добавлена переменная ${id}.` : `Variable ${id} added.`);
    // The note stands right under the new row: both in view together.
    await expect(note).toBeInViewport({ ratio: 1 });
    await expect(name).toBeInViewport({ ratio: 1 });
    await expect(page.locator(".project-screen > .notice")).toHaveCount(0);
    // At 1280 the Project panel is narrow: «Отменить» stays one word on one line.
    const undo = note.getByRole("button", { name: ru ? "Отменить" : "Undo" });
    expect(await undo.evaluate((button) => { const range = document.createRange(); range.selectNodeContents(button); return range.getClientRects().length; })).toBe(1);
    // It reads as a button: the same small-button form as "+ New variable".
    const look = (button: Locator) => button.evaluate((element) => {
      const style = getComputedStyle(element);
      return [style.borderTopWidth, style.borderTopStyle, style.borderRadius, style.backgroundColor, style.paddingLeft].join(" ");
    });
    expect(await look(undo)).toBe(await look(page.getByRole("button", { name: ru ? "+ Новая переменная" : "+ New variable" })));
    await undo.click();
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

/** Files dragged in from the computer: a DataTransfer built in the page. */
async function dropFiles(page: Page, target: Locator, files: { name: string; type: string; bytes: number[] }[]) {
  const transfer = await page.evaluateHandle((list) => {
    const data = new DataTransfer();
    for (const file of list) data.items.add(new File([new Uint8Array(file.bytes)], file.name, { type: file.type }));
    return data;
  }, files);
  const box = (await target.boundingBox())!;
  const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
  await target.dispatchEvent("dragover", { dataTransfer: transfer, ...at });
  await target.dispatchEvent("drop", { dataTransfer: transfer, ...at });
}

for (const lang of LANGS) {
  test(`the shelf's Import picks files right there; a file dropped beside the stage goes to the shelf too; an empty stage says what to do (${lang})`, async ({ page }) => {
    const ru = lang === "ru";
    await newProject(page, lang, ru ? "Полка" : "Shelf");
    await page.getByRole("button", { name: ru ? "Создать" : "Create" }).click();
    // No background yet: the stage says what to do.
    await expect(page.getByTestId("stage-empty-hint")).toHaveText(ru ? "Перетащите сюда картинку с полки" : "Drag a picture here from the shelf");
    // Import on the shelf: the files land on the shelf, the tab stays Scenes.
    await page.getByTestId("shelf-import-input").setInputFiles({ name: "bg_one.png", mimeType: "image/png", buffer: PICTURE });
    await expect(page.getByTestId("stage-note")).toContainText(ru ? "Добавлен 1 файл — он на полке" : "Added 1 file — it's on the shelf");
    const shelf = page.getByTestId("stage-shelf");
    await expect(shelf.locator('[data-shelf-item="picture:assets/images/bg_one.png"]')).toBeVisible();
    await expect(page.getByTestId("library-screen")).toHaveCount(0);
    // Dropped beside the stage (on the strip): the same import, not the old dialog.
    await dropFiles(page, page.getByTestId("moment-next"), [{ name: "bg_two.png", type: "image/png", bytes: [...PICTURE] }]);
    await expect(shelf.locator('[data-shelf-item="picture:assets/images/bg_two.png"]')).toBeVisible();
    await expect(page.getByTestId("library-screen")).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // A picture from the shelf on the stage: the hint is gone.
    await shelf.locator('[data-shelf-item="picture:assets/images/bg_one.png"]').click();
    await expect(page.getByTestId("stage-empty-hint")).toHaveCount(0);
  });
}

for (const lang of LANGS) {
  test(`T4 Show me selects the dialogue box at once (${lang})`, async ({ page }) => {
    await page.addInitScript((locale) => localStorage.setItem("vn-editor-locale", locale), lang);
    await page.goto("/");
    await page.getByTestId("welcome-start-tutorial").click();
    await page.getByTestId("tutorial-step-change_box_colour").locator("button.tutorial-step").click();
    await page.getByTestId("tutorial-show-change_box_colour").click();
    await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", "game.dialogue.box");
    await expect(page.getByTestId("v2-inspector").getByTestId("inspector-setting-dialogue.box.color")).toBeVisible();
  });
}

for (const lang of LANGS) {
  test(`Welcome: each card is one button, hint included; a click on the hint, Enter and Space all work (${lang})`, async ({ page }) => {
    const ru = lang === "ru";
    await page.addInitScript((locale) => localStorage.setItem("vn-editor-locale", locale), lang);
    await page.goto("/");
    for (const [card, button] of [["welcome-tutorial-card", "welcome-start-tutorial"], ["welcome-example-card", "welcome-open-example"], ["welcome-new-card", "welcome-new-empty"]]) {
      const row = page.getByTestId(card);
      const whole = (await row.boundingBox())!;
      const own = (await page.getByTestId(button).boundingBox())!;
      // The button is the whole card, and the hint is inside it.
      expect(Math.abs(own.width - whole.width)).toBeLessThan(2);
      expect(Math.abs(own.height - whole.height)).toBeLessThan(2);
      await expect(page.getByTestId(button).locator("small")).toBeVisible();
      // Title and hint start at the card's left padding, the same on all three cards.
      const title = (await page.getByTestId(button).locator("strong").boundingBox())!;
      const hint = (await page.getByTestId(button).locator("small").boundingBox())!;
      expect(Math.abs(title.x - own.x - 13)).toBeLessThan(2);
      expect(Math.abs(hint.x - own.x - 13)).toBeLessThan(2);
    }
    // Its name is the title; the hint describes it.
    await expect(page.getByRole("button", { name: ru ? "Новый пустой проект" : "New empty project", exact: true })).toBeVisible();
    // A click on the hint text opens the form, like a click on the title.
    await page.getByTestId("welcome-new-empty").locator("small").click();
    await expect(page.getByTestId("welcome-title")).toBeVisible();
    await page.getByRole("button", { name: ru ? "Отмена" : "Cancel" }).click();
    // Enter and Space on the focused card.
    await page.getByTestId("welcome-new-empty").focus();
    await page.keyboard.press("Space");
    await expect(page.getByTestId("welcome-title")).toBeVisible();
    await page.getByRole("button", { name: ru ? "Отмена" : "Cancel" }).click();
    await page.getByTestId("welcome-open-example").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("welcome-start-tutorial")).toHaveCount(0);
  });
}

for (const lang of LANGS) {
  test(`at 1280×720 with the tutorial open, the line panel scrolls to its last field above the tutorial card (${lang})`, async ({ page }) => {
    const ru = lang === "ru";
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.addInitScript((locale) => localStorage.setItem("vn-editor-locale", locale), lang);
    await page.goto("/");
    await page.getByTestId("welcome-start-tutorial").click();
    // The Scenes list shows at least three whole rows, not one clipped row.
    const rows = page.locator(".scene-list li");
    await expect(rows).toHaveCount(4);
    const tutorialTop = async () => (await page.getByTestId("tutorial-panel").boundingBox())!.y;
    for (let i = 0; i < 3; i += 1) {
      const row = (await rows.nth(i).boundingBox())!;
      expect(row.y + row.height).toBeLessThanOrEqual(await tutorialTop());
    }
    await page.getByTestId("tutorial-step-change_line").locator("button.tutorial-step").click();
    await page.getByTestId("tutorial-show-change_line").click();
    const inspector = page.getByTestId("stage-inspector");
    await expect(inspector).toBeVisible();
    const pause = inspector.getByText(ru ? "Пауза перед следующим словом" : "Pause before the next word").first();
    // The caret's pause field exists only while the stage text is open; wait for
    // it instead of sending Escape, which could close the opening field.
    await expect(pause).toBeVisible();
    await pause.scrollIntoViewIfNeeded();
    const box = (await pause.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(await tutorialTop());
    expect(box.y).toBeGreaterThan(40);
  });
}

test("the credits field keeps the usual outline on plain focus; yellow is only the Problems jump", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.locator(".rail").getByRole("button", { name: "Project", exact: true }).click();
  const credits = page.locator('[data-project-field="credits"]');
  const title = page.locator('[data-project-field="title"]');
  const outline = (locator: Locator) => locator.evaluate((element) => getComputedStyle(element).outlineColor);
  await title.focus();
  const usual = await outline(title);
  await credits.focus();
  await expect(credits).not.toHaveClass(/issue-focus/);
  expect(await outline(credits)).toBe(usual);
  expect(await outline(credits)).not.toBe("rgb(255, 210, 122)");
});

for (const lang of LANGS) {
  test(`D3: the stage note says in plain words which answer the still took, by the card's number (${lang})`, async ({ page }) => {
    const ru = lang === "ru";
    await page.addInitScript((locale) => localStorage.setItem("vn-editor-locale", locale), lang);
    await page.goto("/");
    await page.getByRole("button", { name: ru ? "Открыть демо-проект" : "Open demo project" }).click();
    await page.waitForFunction(() => Boolean((window as any).__VN_EDITOR_STORE__?.getState().snapshot?.project.scenes.rooftop));
    // A choice whose answers both go on in the scene, before the last line.
    await page.evaluate(() => {
      const store = (window as any).__VN_EDITOR_STORE__.getState();
      store.mutateProject((project: any) => {
        const rooftop = project.scenes.rooftop;
        const at = rooftop.steps.findIndex((step: any) => step.id === "s5");
        const choice = { type: "choice", id: "ask_d3", options: [{ label: "Yes", then: "continue" }, { label: "No", then: "continue" }] };
        const steps = [...rooftop.steps.slice(0, at), choice, ...rooftop.steps.slice(at)];
        return { ...project, scenes: { ...project.scenes, rooftop: { ...rooftop, steps } } };
      });
    });
    // Cards: 1 = up to the first line, 2 = the choice, 3 = the line after it.
    await expect(page.getByTestId("moment-3")).toBeVisible();
    await page.getByTestId("moment-2").click();
    const note = page.getByTestId("preview-assumed");
    await expect(note).toContainText(ru ? "Показано:" : "Shown:");
    await expect(note).toContainText(ru ? "в моменте 2 выбран первый доступный ответ" : "at moment 2, the first answer the player can pick was chosen");
    await expect(note).not.toContainText(/step \d|шаг \d|first visible/);
    // The same choice is not named twice ("earlier in the scene, …").
    await expect(note).not.toContainText(ru ? "раньше в сцене" : "earlier in the scene");
  });
}
