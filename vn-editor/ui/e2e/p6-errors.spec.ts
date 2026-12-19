import { expect, test, type Page } from "@playwright/test";

// Plain errors P6 fixes (#ksretkcr, report `reports/qa-plain-errors`):
// F2 screens inline issue, F3 theme inline issue, F4 runtime-warning asset
// landing, F5 animation import errors, F5b style parse details, F6 mock swap
// validation. Each runs in en and ru.

type Locale = "en" | "ru";
const LOCALES: Locale[] = ["en", "ru"];

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEElEQVR4nGP4z8DwHwohFABFzAf5Zsv/OQAAAABJRU5ErkJggg==",
  "base64",
);

async function openDemo(page: Page, locale: Locale) {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  if (locale === "ru") await page.getByTestId("language-switch").selectOption("ru");
}

async function openProblems(page: Page) {
  await page.locator(".rail").getByRole("button", { name: /Problems|Проблемы/ }).click();
  await expect(page.getByTestId("problems-panel")).toBeVisible();
}

/** Main text of an error block without its Details fold. */
async function mainText(locator: ReturnType<Page["locator"]>): Promise<string> {
  return locator.evaluate((el) => {
    const copy = el.cloneNode(true) as HTMLElement;
    copy.querySelectorAll("details").forEach((node) => node.remove());
    return copy.textContent ?? "";
  });
}

for (const locale of LOCALES) {
  const ru = locale === "ru";

  test(`F1 (${locale}): "Open this moment" on a bad option condition focuses that condition's variable`, async ({ page }) => {
    await openDemo(page, locale);
    await page.evaluate(async () => {
      const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
      store.mutateProject((project: any) => {
        const rooftop = project.scenes.rooftop;
        const options = rooftop.exit.options.map((option: any, index: number) =>
          index === 0 ? { ...option, condition: { all: [{ variable: "missing", op: "eq", value: true }] } } : option,
        );
        return { ...project, scenes: { ...project.scenes, rooftop: { ...rooftop, exit: { ...rooftop.exit, options } } } };
      });
      await store.validateNow();
    });
    await openProblems(page);
    const card = page.getByTestId("problem-card").filter({ hasText: /missing/ }).first();
    await card.locator(".v2-problem-main").click();
    await expect(card.getByTestId("problem-action")).toHaveText(ru ? "Открыть этот момент" : "Open this moment");
    await card.getByTestId("problem-action").click();
    const inspector = page.getByTestId("stage-inspector");
    const field = inspector.locator('[data-issue-field="options[0].condition.all[0].variable"]');
    await expect(field).toHaveCount(1);
    await expect(field).toBeFocused();
    // The ending choice's condition fold is open in the stage panel, under its focus root.
    await expect(inspector).toHaveAttribute("data-choice", "exit");
    await expect(inspector.getByTestId("stage-answer-condition-editor-0")).toBeVisible();
  });

  test(`F1 (${locale}): "Open this moment" on a choice with no options focuses Add option`, async ({ page }) => {
    await openDemo(page, locale);
    await page.evaluate(async () => {
      const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
      store.mutateProject((project: any) => {
        const rooftop = project.scenes.rooftop;
        return { ...project, scenes: { ...project.scenes, rooftop: { ...rooftop, exit: { type: "choice", options: [] } } } };
      });
      await store.validateNow();
    });
    await openProblems(page);
    const card = page.getByTestId("problem-card").filter({ hasText: ru ? /нет вариантов|без вариантов|вариант/ : /no options|option/ }).first();
    await card.locator(".v2-problem-main").click();
    await card.getByTestId("problem-action").click();
    const add = page.getByTestId("stage-inspector").locator('button[data-issue-field="options"]');
    await expect(add).toHaveCount(1);
    await expect(add).toBeFocused();
    await expect(add).toHaveText(ru ? "+ Добавить ответ" : "+ Add answer");
  });

  test(`F3 (${locale}): theme value out of range shows its message and fold at the field in Design → All settings`, async ({ page }) => {
    await openDemo(page, locale);
    await page.evaluate(async () => {
      const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
      const theme = store.snapshot.theme;
      store.updateTheme({ ...theme, screen: { ...(theme.screen ?? {}), base_width: 9000 } });
      await store.validateNow();
    });
    await openProblems(page);
    const card = page.getByTestId("problem-card").filter({ hasText: ru ? /должно быть от 640 до 3840/ : /must be between 640 and 3840/ }).first();
    await card.locator(".v2-problem-main").click();
    await card.getByTestId("problem-action").click();
    const all = page.getByTestId("v2-all-settings");
    await expect(all).toBeVisible();
    const row = all.locator('.v2-setting-row[data-setting-path="screen.base_width"]');
    await expect(row).toHaveClass(/issue-focus/);
    await expect(row).toHaveClass(/has-issue/);
    const issues = row.getByTestId("setting-issues");
    // The error, not the 16:9 hint the same width also gets.
    const message = issues.locator('.error-text[data-theme-issue-field="screen.base_width"]');
    await expect(message).toHaveCount(1);
    // In the control's units (px); Problems keeps the plain numbers.
    await expect(message).toHaveText(
      ru
        ? "Значение должно быть от 640 до 3840\u00a0px (сейчас 9000\u00a0px). Выберите значение из этого диапазона."
        : "This value must be between 640 and 3840\u00a0px (now 9000\u00a0px). Choose a value in that range.",
    );
    await expect(row.locator("input:focus, button:focus, select:focus")).toHaveCount(1);
    const fold = issues.locator('.v2-setting-issue:has(.error-text[data-theme-issue-field="screen.base_width"])').getByTestId("details-fold");
    await expect(fold).not.toHaveAttribute("open", "");
    await expect(fold.locator("summary")).toHaveText(ru ? "Подробности для сообщения об ошибке" : "Details for bug reports");
    await fold.locator("summary").click();
    await expect(fold.getByTestId("details-text")).toContainText("code: theme_value.range");
    await expect(fold.getByTestId("details-text")).toContainText("path: screen.base_width");

    // Language switch re-renders the text and keeps the fold open.
    await page.getByTestId("language-switch").selectOption(ru ? "en" : "ru");
    await expect(message).toContainText(ru ? "must be between 640 and 3840" : "должно быть от 640 до 3840");
    await expect(fold).toHaveAttribute("open", "");

    // Fixing the value removes the inline issue.
    await page.evaluate(async () => {
      const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
      const theme = store.snapshot.theme;
      store.updateTheme({ ...theme, screen: { ...(theme.screen ?? {}), base_width: 1920 } });
      await store.validateNow();
    });
    await expect(row.locator(".error-text")).toHaveCount(0);
  });

  test(`F3 (${locale}): an error in a folded "Not used by the game yet" setting opens the group and shows at the row`, async ({ page }) => {
    await openDemo(page, locale);
    await page.evaluate(async () => {
      const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any; setState: (value: any) => void } }).__VN_EDITOR_STORE__;
      const state = store.getState();
      const theme = structuredClone(state.snapshot.theme);
      theme.menus ??= {};
      theme.menus.chrome ??= {};
      theme.menus.chrome.side_tab ??= {};
      theme.menus.chrome.side_tab.style ??= {};
      theme.menus.chrome.side_tab.style.hover = { ...(theme.menus.chrome.side_tab.style.hover ?? {}), color: "not-a-colour" };
      state.updateTheme(theme);
      await state.validateNow();
      state.setTab("theme");
      store.setState({ visualSelectedId: "menus.chrome.side_tab" });
    });
    await page.getByTestId("open-all-settings").click();
    const all = page.getByTestId("v2-all-settings");
    await expect(all.getByTestId("all-settings-inactive")).toHaveAttribute("open", "");
    const issue = all.locator('.error-text[data-theme-issue-field="menus.chrome.side_tab.style.hover.color"]');
    await expect(issue).toHaveCount(1);
    await expect(issue).toBeVisible();
    await expect(all.locator('.v2-setting-row.has-issue:has(.error-text[data-theme-issue-field="menus.chrome.side_tab.style.hover.color"])')).toHaveCount(1);
    await expect(issue).toContainText(ru ? "некорректен" : "isn’t valid");
  });

  test(`F3 (${locale}): a see-through range error uses the control's 0–100 % scale, not 0–1`, async ({ page }) => {
    await openDemo(page, locale);
    await page.evaluate(async () => {
      const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any; setState: (value: any) => void } }).__VN_EDITOR_STORE__;
      const state = store.getState();
      const theme = structuredClone(state.snapshot.theme);
      theme.dialogue.box.opacity = 7;
      state.updateTheme(theme);
      await state.validateNow();
      state.setTab("theme");
      store.setState({ visualSelectedId: "game.dialogue.box" });
    });
    const inspector = page.getByTestId("v2-inspector");
    const issue = inspector.locator('.error-text[data-theme-issue-field="dialogue.box.opacity"]');
    await expect(issue).toHaveCount(1);
    await expect(issue).toHaveText(
      ru
        ? "Значение должно быть от 0 до 100\u00a0% (сейчас −600\u00a0%). Выберите значение из этого диапазона."
        : "This value must be between 0 and 100\u00a0% (now −600\u00a0%). Choose a value in that range.",
    );
    await expect(issue).not.toContainText(ru ? "(сейчас 7)" : "(now 7)");
    const row = inspector.locator('.v2-setting-row.has-issue:has(.error-text[data-theme-issue-field="dialogue.box.opacity"])');
    await expect(row.locator('input[type="number"]')).toHaveValue("-600");
    // The fold keeps the stored values for bug reports.
    await row.getByTestId("details-fold").locator("summary").click();
    await expect(row.getByTestId("details-text")).toContainText("code: theme_value.range");
    await expect(row.getByTestId("details-text")).toContainText("path: dialogue.box.opacity");
  });

  test(`F2 (${locale}): an empty help row action shows once in Content and at the field in the Design inspector`, async ({ page }) => {
    await openDemo(page, locale);
    await page.evaluate(async () => {
      const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
      const screens = structuredClone(store.snapshot.screens);
      screens.help[0].rows[1].action = "";
      store.updateScreens(screens);
      await store.validateNow();
    });
    await openProblems(page);
    const plain = ru
      ? "Текстовое поле в содержимом экранов пустое. Заполните его или уберите элемент."
      : "A text field in Screens is empty. Fill it in or remove the item.";
    const card = page.getByTestId("problem-card").filter({ hasText: plain }).first();
    await card.locator(".v2-problem-main").click();
    await card.getByTestId("problem-action").click();

    // Design inspector: the focused Action field carries its message + closed fold.
    const inspector = page.getByTestId("v2-inspector");
    await expect(inspector).toBeVisible();
    const issue = inspector.locator('[data-screens-issue-field="help[0].rows[1].action"]');
    await expect(issue).toHaveCount(1);
    // At its own row the text is short: the artist is already in that field.
    const short = { en: "This field is empty. Fill it in or remove the line.", ru: "Поле пустое. Заполните его или уберите строку." };
    await expect(issue).toHaveText(short[locale]);
    const row = inspector.locator('.v2-setting-row:has([data-screens-issue-field="help[0].rows[1].action"])');
    await expect(row).toHaveClass(/issue-focus/);
    await expect(row.locator("input:focus")).toHaveCount(1);
    await expect(row.locator("input:focus")).toHaveValue("");
    const fold = row.getByTestId("details-fold");
    await expect(fold).not.toHaveAttribute("open", "");
    await fold.locator("summary").click();
    await expect(fold.getByTestId("details-text")).toContainText("code: screens_invalid.empty_text");
    await expect(fold.getByTestId("details-text")).toContainText("path: help[0].rows[1].action");
    await page.getByTestId("language-switch").selectOption(ru ? "en" : "ru");
    await expect(issue).toHaveText(short[ru ? "en" : "ru"]);
    await expect(fold).toHaveAttribute("open", "");
    await page.getByTestId("language-switch").selectOption(locale);

    // Screens content form: the same issue renders once (at the row, not at the section).
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("vn-open-screens-content", { detail: { field: "help[0].rows[1].action" } })));
    const content = page.locator(".screens-issues [data-screens-issue-field=\"help[0].rows[1].action\"]");
    await expect(content).toHaveCount(1);
    await expect(content).toHaveText(plain);
  });

  test(`F4 (${locale}): runtime warning "Open Assets" selects the named sound in Library`, async ({ page }) => {
    await openDemo(page, locale);
    await page.locator("header").getByRole("button", { name: ru ? /^Играть отсюда/ : /^Play from here/ }).click();
    const player = page.frameLocator(".preview-overlay iframe.preview-player");
    await player.getByRole("button", { name: "No audio" }).click();
    await page.getByRole("button", { name: ru ? "Закрыть превью" : "Close preview" }).click();
    await openProblems(page);
    const card = page.getByTestId("problem-card").filter({ hasText: ru ? /услыш|звук/i : /hear|sound/i }).first();
    await card.locator(".v2-problem-main").click();
    await expect(card.getByTestId("problem-action")).toHaveText(ru ? /Открыть «Ресурсы»|Открыть ресурсы|Библиотек/ : /Open Assets/);
    await card.getByTestId("problem-action").click();
    const active = page.locator(".asset-card.active");
    await expect(active).toHaveCount(1);
    await expect(active).toHaveAttribute("data-asset-path", "assets/audio/theme.ogg");
  });

  test(`F5 (${locale}): animation import errors are plain, have a fold and re-render on en↔ru`, async ({ page }) => {
    await openDemo(page, locale);
    await page.locator(".rail").getByRole("button", { name: ru ? "Библиотека" : "Library", exact: true }).click();
    await page.getByRole("button", { name: ru ? "Импорт" : "Import", exact: true }).click();
    await page.getByTestId("import-animation").click();
    const dialog = page.locator('.modal[role="dialog"]');
    await expect(dialog).toHaveAccessibleName(ru ? "Импорт анимации" : "Import animation");
    const files = dialog.locator('input[type="file"]');

    // Broken PNG.
    await files.setInputFiles({ name: "broken.png", mimeType: "image/png", buffer: Buffer.from("not an image") });
    const error = dialog.getByTestId("animation-import-error");
    await expect(error).toBeVisible();
    const broken = {
      en: "“broken.png” couldn’t be opened as a picture. The file may be damaged. Choose another file.",
      ru: "«broken.png» не удалось открыть как картинку. Возможно, файл повреждён. Выберите другой файл.",
    };
    await expect(error.locator(".error-notice-message")).toHaveText(broken[locale]);
    expect(await mainText(error)).not.toContain("Image could not be decoded");
    const fold = error.getByTestId("details-fold");
    await expect(fold).not.toHaveAttribute("open", "");
    await fold.locator("summary").click();
    await expect(fold.getByTestId("details-text")).toContainText("code: asset.import.undecodable");
    await expect(fold.getByTestId("details-text")).toContainText("path: broken.png");
    await expect(fold.getByTestId("details-text")).toContainText("raw: Image could not be decoded.");
    await page.getByTestId("language-switch").selectOption(ru ? "en" : "ru");
    await expect(error.locator(".error-notice-message")).toHaveText(broken[ru ? "en" : "ru"]);
    await expect(fold).toHaveAttribute("open", "");
    await page.getByTestId("language-switch").selectOption(locale);

    // Video.
    await files.setInputFiles({ name: "clip.mp4", mimeType: "video/mp4", buffer: Buffer.from("video") });
    const video = {
      en: "“clip.mp4” is a video. Animations can’t use video: choose a GIF, APNG or WebP file, or PNG/WebP frames.",
      ru: "«clip.mp4» — это видео. Анимация не может быть из видео: выберите файл GIF, APNG или WebP либо кадры PNG/WebP.",
    };
    await expect(error.locator(".error-notice-message")).toHaveText(video[locale]);
    await expect(error.getByTestId("details-fold")).not.toHaveAttribute("open", "");
    await expect(error.getByTestId("details-text")).toContainText("code: asset.import.video_unsupported");
    await page.getByTestId("language-switch").selectOption(ru ? "en" : "ru");
    await expect(error.locator(".error-notice-message")).toHaveText(video[ru ? "en" : "ru"]);
    await page.getByTestId("language-switch").selectOption(locale);

    // A good file clears the error.
    await files.setInputFiles({ name: "ok.png", mimeType: "image/png", buffer: PNG });
    await expect(error).toHaveCount(0);
  });

  test(`F5b (${locale}): a broken style keeps the parser error and file name in Details`, async ({ page }) => {
    await openDemo(page, "en");
    await page.getByRole("button", { name: "Screens", exact: true }).click();
    await page.getByRole("button", { name: "Styles", exact: true }).click();
    await expect(page.getByTestId("style-gallery")).toBeVisible();
    if (ru) await page.getByTestId("language-switch").selectOption("ru");
    const chooser = page.waitForEvent("filechooser");
    await page.getByTestId("style-import").click();
    await (await chooser).setFiles({ name: "broken.vnstyle.json", mimeType: "application/json", buffer: Buffer.from("not json{") });
    const error = page.getByTestId("style-error");
    await expect(error.locator(".error-notice-message")).toHaveText(
      ru
        ? "Это не корректный файл стиля VN-Maker. Выберите файл стиля, сохранённый из VN-Maker."
        : "This file isn’t a valid VN-Maker style. Choose a style file exported from VN-Maker.",
    );
    await expect(error).toBeVisible();
    const fold = error.getByTestId("details-fold");
    await expect(fold).not.toHaveAttribute("open", "");
    await fold.locator("summary").click();
    const text = fold.getByTestId("details-text");
    await expect(text).toContainText("code: style.parse");
    await expect(text).toContainText("path: broken.vnstyle.json");
    await expect(text).toContainText("raw: ");
    await expect(text).not.toContainText(ru ? "raw: Это не корректный файл стиля" : "raw: This file isn’t a valid VN-Maker style");
  });

  test(`F6 (${locale}): a theme made invalid after the mock preview loaded shows the preview validation error`, async ({ page }) => {
    await openDemo(page, locale);
    const frame = page.getByTestId("v2-stage").locator('[data-testid="step-preview"] iframe').first();
    await expect(frame).toBeVisible();
    // Wait until the stage player is connected (hot-swap capable).
    await expect.poll(async () => frame.evaluate((el: HTMLIFrameElement) => Boolean(el.contentWindow?.document.readyState === "complete"))).toBe(true);
    await page.evaluate(async () => {
      const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
      const theme = store.snapshot.theme;
      store.updateTheme({ ...theme, screen: { ...(theme.screen ?? {}), base_width: 9000 } });
    });
    const error = page.getByRole("alert").filter({ hasText: ru ? "В теме есть проблемы" : "Theme has problems" }).first();
    await expect(error).toBeVisible();
    const fold = error.getByTestId("details-fold");
    await expect(fold).not.toHaveAttribute("open", "");
    await expect(fold.getByTestId("details-text")).toContainText("code: preview.validation");
  });
}
