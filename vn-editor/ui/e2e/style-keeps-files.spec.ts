import fs from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// #cy9e4fyb (QA P1-2): «Use this style» keeps the artist's own files — the
// title background and logo here — under every built-in style, the try-on bar
// says so, and Undo/Redo still step over each apply.

type Theme = Record<string, any>;
type Store = {
  getState(): {
    snapshot: { theme: Theme | null } | null;
    updateTheme(theme: Theme): void;
  };
};

const UI = {
  en: {
    open: "Open demo project",
    screens: "Screens",
    styles: "Styles",
    keeps: "Kept: title background, logo",
    frames: "Replaced: button and dialogue-box frames — your pictures stay in the Library",
    imported: "Replaced: logo — your pictures stay in the Library",
    mine: "Replaced: title background — your pictures stay in the Library",
  },
  ru: {
    open: "Открыть демо-проект",
    screens: "Экраны",
    styles: "Стили",
    keeps: "Останутся ваши: фон титула, логотип",
    frames: "Заменит: рамки кнопок и окна диалога — ваши картинки останутся в Библиотеке",
    imported: "Заменит: логотип — ваши картинки останутся в Библиотеке",
    mine: "Заменит: фон титула — ваши картинки останутся в Библиотеке",
  },
} as const;
const STYLES = ["classic_night", "paper", "high_contrast", "warm_ink", "arcade_blue", "mono"];
const BACKGROUND = "assets/images/bg_hallway.png";
const LOGO = "assets/images/anna_neutral.png";
const FONT = "assets/fonts/LiberationSerif-Regular.ttf";
const FRAME = "assets/images/theme_button.png";

async function title(page: Page): Promise<{ background: unknown; logo: unknown; color: unknown }> {
  return page.evaluate(() => {
    const theme = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState().snapshot?.theme;
    return { background: theme?.title?.background ?? null, logo: theme?.title?.logo ?? null, color: theme?.title?.background_color ?? null };
  });
}

async function clickCard(page: Page, id: string) {
  const card = page.getByTestId(`style-card-${id}`);
  const detail = page.getByTestId("style-detail");
  await expect(async () => {
    const current = await detail.evaluateAll((nodes) => nodes[0]?.getAttribute("data-style-id") ?? null);
    if (current !== id) await card.locator("button.style-card-main").click();
    await expect(detail).toHaveAttribute("data-style-id", id, { timeout: 1500 });
  }).toPass({ timeout: 10_000 });
}

/** The demo with the artist's own title background, logo, dialogue font and
 * title button frame, in the style gallery. */
async function openWithOwnFiles(page: Page, lang: "en" | "ru") {
  await page.addInitScript((value) => localStorage.setItem("vn-editor-locale", value), lang);
  await page.goto("/");
  await page.getByRole("button", { name: UI[lang].open }).click();
  await page.waitForFunction(() => Boolean((window as unknown as { __VN_EDITOR_STORE__?: Store }).__VN_EDITOR_STORE__?.getState().snapshot?.theme));
  await page.evaluate(
    ({ background, logo, font, frame }) => {
      const state = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
      const theme = state.snapshot!.theme!;
      state.updateTheme({
        ...theme,
        fonts: { ...theme.fonts, dialogue: { path: font, license: "assets/fonts/LiberationSerif-LICENSE.txt" } },
        title: { ...theme.title, background, logo, button: { ...theme.title.button, normal: { ...theme.title.button.normal, image: frame } } },
      });
    },
    { background: BACKGROUND, logo: LOGO, font: FONT, frame: FRAME },
  );
  await expect.poll(async () => (await own(page)).background).toBe(BACKGROUND);
  await page.getByRole("button", { name: UI[lang].screens, exact: true }).click();
  await page.getByRole("button", { name: UI[lang].styles, exact: true }).click();
  await expect(page.getByTestId("style-presets").locator(".style-card")).toHaveCount(STYLES.length);
}

async function own(page: Page) {
  return page.evaluate(() => {
    const theme = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState().snapshot?.theme;
    return {
      background: theme?.title?.background ?? null,
      logo: theme?.title?.logo ?? null,
      font: theme?.fonts?.dialogue?.path ?? null,
      frame: theme?.title?.button?.normal?.image ?? null,
    };
  });
}

for (const lang of ["en", "ru"] as const) {
  test(`Paper keeps the artist's background and font, resets their frame; one Ctrl+Z brings all back (${lang})`, async ({ page }) => {
    await openWithOwnFiles(page, lang);
    const before = await own(page);
    expect(before).toEqual({ background: BACKGROUND, logo: LOGO, font: FONT, frame: FRAME });
    await clickCard(page, "paper");
    await expect(page.getByTestId("style-tryon-kept")).toContainText(UI[lang].keeps);
    await expect(page.getByTestId("style-tryon-replaced")).toHaveText(UI[lang].frames);
    await page.getByTestId("style-apply").click();
    await expect.poll(() => own(page)).toEqual({ background: BACKGROUND, logo: LOGO, font: FONT, frame: null });
    await page.locator("body").click({ position: { x: 1, y: 1 } });
    await page.keyboard.press("Control+z");
    await expect.poll(() => own(page)).toEqual(before);
  });

  test(`an imported style file: null keeps the artist's file, its own file replaces it (${lang})`, async ({ page }) => {
    await openWithOwnFiles(page, lang);
    const file = test.info().outputPath("own-logo.vnstyle.json");
    fs.writeFileSync(
      file,
      JSON.stringify({
        style_version: 1,
        id: "own_logo",
        name: "Own logo",
        license: "CC0-1.0",
        theme: { title: { background: null, background_color: "#203040", logo: "assets/images/mira_neutral.png" }, fonts: { dialogue: null } },
      }),
    );
    const chooser = page.waitForEvent("filechooser");
    await page.getByTestId("style-import").click();
    await (await chooser).setFiles(file);
    await expect(page.getByTestId("style-detail")).toHaveAttribute("data-style-id", "own_logo");
    await expect(page.getByTestId("style-tryon-replaced")).toHaveText(UI[lang].imported);
    await expect(page.getByTestId("style-apply")).toBeEnabled();
    await page.getByTestId("style-apply").click();
    await expect.poll(() => own(page)).toEqual({ background: BACKGROUND, logo: "assets/images/mira_neutral.png", font: FONT, frame: FRAME });
  });

  test(`a My styles round-trip brings the files it was saved with (${lang})`, async ({ page }) => {
    await openWithOwnFiles(page, lang);
    await page.getByTestId("style-save-open").click();
    await page.getByTestId("style-save-name").fill("Mine");
    await page.getByTestId("style-save-license").selectOption("CC0-1.0");
    await page.getByTestId("style-save-submit").click();
    await expect(page.getByTestId("style-my-styles").getByTestId("style-card-mine")).toBeVisible();
    // The artist then picks another title background.
    await page.evaluate(() => {
      const state = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
      const theme = state.snapshot!.theme!;
      state.updateTheme({ ...theme, title: { ...theme.title, background: "assets/images/bg_rooftop.png" } });
    });
    await expect.poll(async () => (await own(page)).background).toBe("assets/images/bg_rooftop.png");
    await clickCard(page, "mine");
    // The saved style brings its own title background: the bar says it replaces the artist's.
    await expect(page.getByTestId("style-tryon-replaced")).toHaveText(UI[lang].mine);
    await expect(page.getByTestId("style-apply")).toBeEnabled();
    await page.getByTestId("style-apply").click();
    await expect.poll(() => own(page)).toEqual({ background: BACKGROUND, logo: LOGO, font: FONT, frame: FRAME });
  });

  test(`a style's own picture is its: the next style clears it, unless the artist picked one (${lang})`, async ({ page }) => {
    await openWithOwnFiles(page, lang);
    // The artist has no title background of their own.
    await page.evaluate(() => {
      const state = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
      const theme = state.snapshot!.theme!;
      state.updateTheme({ ...theme, title: { ...theme.title, background: null } });
    });
    await expect.poll(async () => (await own(page)).background).toBeNull();
    const file = test.info().outputPath("with-art.vnstyle.json");
    fs.writeFileSync(
      file,
      JSON.stringify({ style_version: 1, id: "with_art", name: "With art", license: "CC0-1.0", theme: { title: { background: "assets/images/bg_rooftop.png" } } }),
    );
    const chooser = page.waitForEvent("filechooser");
    await page.getByTestId("style-import").click();
    await (await chooser).setFiles(file);
    await expect(page.getByTestId("style-detail")).toHaveAttribute("data-style-id", "with_art");
    // Nothing of the artist's is replaced: they had no background.
    await expect(page.getByTestId("style-tryon-replaced")).toHaveCount(0);
    await expect(page.getByTestId("style-apply")).toBeEnabled();
    await page.getByTestId("style-apply").click();
    await expect.poll(async () => (await own(page)).background).toBe("assets/images/bg_rooftop.png");

    // Paper next: the last style's picture goes, and the bar doesn't call it the artist's.
    await clickCard(page, "paper");
    await expect(page.getByTestId("style-tryon-kept")).not.toContainText(lang === "ru" ? "фон титула" : "title background");
    await page.getByTestId("style-apply").click();
    await expect.poll(async () => (await own(page)).background).toBeNull();
    // Its logo and font were the artist's: they stay.
    expect(await own(page)).toEqual({ background: null, logo: LOGO, font: FONT, frame: null });
  });

  test(`every built-in style keeps the artist's title background and logo; Undo/Redo still work (${lang})`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem("vn-editor-locale", value), lang);
    await page.goto("/");
    await page.getByRole("button", { name: UI[lang].open }).click();
    await page.waitForFunction(() => Boolean((window as unknown as { __VN_EDITOR_STORE__?: Store }).__VN_EDITOR_STORE__?.getState().snapshot?.theme));
    await page.evaluate(
      ({ background, logo }) => {
        const state = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
        const theme = state.snapshot!.theme!;
        state.updateTheme({ ...theme, title: { ...theme.title, background, logo } });
      },
      { background: BACKGROUND, logo: LOGO },
    );
    await expect.poll(async () => (await title(page)).background).toBe(BACKGROUND);

    await page.getByRole("button", { name: UI[lang].screens, exact: true }).click();
    await page.getByRole("button", { name: UI[lang].styles, exact: true }).click();
    await expect(page.getByTestId("style-presets").locator(".style-card")).toHaveCount(STYLES.length);

    for (const id of STYLES) {
      const before = await title(page);
      await clickCard(page, id);
      // The try-on bar says what stays.
      await expect(page.getByTestId("style-tryon-kept")).toContainText(UI[lang].keeps);
      await expect(page.getByTestId("style-apply")).toBeEnabled();
      await page.getByTestId("style-apply").click();
      await expect(page.getByTestId("style-tryon-bar")).toHaveCount(0);
      await expect.poll(() => title(page)).toEqual(expect.objectContaining({ background: BACKGROUND, logo: LOGO }));
      const after = await title(page);

      // One Undo brings the look before this style back, Redo the style again.
      await page.getByTestId("history-undo").click();
      await expect.poll(() => title(page)).toEqual(before);
      await page.getByTestId("history-redo").click();
      await expect.poll(() => title(page)).toEqual(after);
      expect(after.background).toBe(BACKGROUND);
    }
  });
}
