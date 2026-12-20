import { expect, test, type Page } from "@playwright/test";
import { addStep } from "./v2";

type Lang = "en" | "ru";
const LANGS: Lang[] = ["en", "ru"];

const ZONES = {
  type: "hotspots",
  complete: "all_required",
  hotspots: [
    { id: "door", area: { kind: "rect", x: 0.18, y: 0.24, w: 0.24, h: 0.42 }, tooltip: "Door", then: "continue" },
    { id: "sign", area: { kind: "rect", x: 0.58, y: 0.24, w: 0.24, h: 0.26 }, tooltip: "Sign", required: true, then: "continue" },
  ],
};

for (const lang of LANGS) {
  test(`${lang}: a new project dims a visited zone in the starter theme and Space keeps it visible`, async ({ page }) => {
    await page.addInitScript((locale) => localStorage.setItem("vn-editor-locale", locale), lang);
    await page.goto("/");
    await page.getByTestId("welcome-new-empty").click();
    await expect(page.getByTestId("welcome-parent")).not.toHaveValue("");
    await page.getByTestId("welcome-title").fill(lang === "ru" ? "Зоны" : "Zones");
    await page.getByRole("button", { name: lang === "ru" ? "Создать" : "Create" }).click();
    await expect(page.getByTestId("story-stage")).toBeVisible();
    const theme = await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().snapshot.theme);
    expect(theme.hotspots.visited.dim).toBe(0.35);
    expect(theme.hotspots.visited.tint ?? null).toBeNull();
    expect(theme.hotspots.visited.mark ?? null).toBeNull();

    await addStep(page, "hotspots");
    await page.evaluate((zones) => {
      const store = (window as any).__VN_EDITOR_STORE__.getState();
      const scene = store.snapshot.project.scenes[store.sceneId];
      const index = scene.steps.findIndex((step: { type: string }) => step.type === "hotspots");
      store.updateStep(store.sceneId, index, { ...scene.steps[index], ...zones });
    }, ZONES);
    await expect(page.getByTestId("preview-frame")).toHaveAttribute("data-still-settled", "1");
    await page.getByTestId("hotspot-tool-player").click();
    await expect(page.getByTestId("hotspot-tool-player")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("preview-frame")).toHaveAttribute("data-still-settled", "1");

    const frame = page.frameLocator('iframe[data-testid="preview-frame"]');
    const door = frame.locator('[data-hotspot="door"]');
    const sign = frame.locator('[data-hotspot="sign"]');
    await expect(door).toBeVisible();
    await door.click();
    await expect(door).toHaveClass(/visited/);
    // Space shows every zone: the visited one stays visible but fainter.
    await frame.locator("body").dispatchEvent("keydown", { code: "Space", key: " " });
    await expect(frame.locator("#still-hotspots")).toHaveClass(/show-all/);
    await expect.poll(() => door.evaluate((el) => Number(getComputedStyle(el).opacity))).toBeCloseTo(0.65, 2);
    expect(await sign.evaluate((el) => Number(getComputedStyle(el).opacity))).toBeCloseTo(1, 2);
    for (const zone of [door, sign]) {
      const box = await zone.boundingBox();
      expect(box?.width ?? 0).toBeGreaterThan(20);
      expect(box?.height ?? 0).toBeGreaterThan(20);
    }
  });
}

async function openDemoDirty(page: Page, lang: Lang) {
  await page.addInitScript((locale) => localStorage.setItem("vn-editor-locale", locale), lang);
  await page.goto("/");
  await page.getByRole("button", { name: lang === "ru" ? "Открыть демо-проект" : "Open demo project" }).click();
  await expect(page.getByTestId("story-stage")).toBeVisible();
  // Two different edits give Undo and Redo something to do and keep Save enabled.
  await page.evaluate(() => {
    const store = (window as any).__VN_EDITOR_STORE__.getState();
    const first = store.snapshot.theme;
    store.updateTheme({ ...first, title: { ...first.title, subtitle_text: { ...first.title.subtitle_text, size: 31 } } });
    const second = store.snapshot.theme;
    store.updateTheme({ ...second, title: { ...second.title, title_text: { ...second.title.title_text, size: 31 } } });
  });
  await page.getByTestId("history-undo").click();
  await expect(page.getByTestId("history-redo")).toBeEnabled();
}

const ring = (locator: ReturnType<Page["locator"]>) =>
  locator.evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      focusVisible: el.matches(":focus-visible"),
      outline: `${style.outlineStyle} ${style.outlineWidth}`,
    };
  });

for (const lang of LANGS) {
  test(`${lang}: choosing a language with the mouse leaves no focus ring, Tab shows it; header controls match`, async ({ page }) => {
    await openDemoDirty(page, lang);
    const language = page.getByTestId("language-switch");

    // Keyboard focus on the language switcher and every header control shows the ring.
    await page.getByTestId("help-button").focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    const controls = [
      page.getByTestId("help-button"),
      language,
      page.getByTestId("history-undo"),
      page.getByTestId("history-redo"),
      page.locator(".topbar button.primary"),
      page.getByTestId("play-from-here"),
      page.locator(".topbar .actions > button").last(),
    ];
    for (const control of controls) {
      await expect(control).toBeFocused();
      expect(await ring(control)).toEqual({ focusVisible: true, outline: "solid 2px" });
      await page.keyboard.press("Tab");
    }

    // Choose the other language with the pointer: focus stays, no ring.
    const box = (await language.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await language.selectOption(lang === "en" ? "ru" : "en");
    await expect(language).toHaveValue(lang === "en" ? "ru" : "en");
    expect((await ring(language)).outline.startsWith("none")).toBe(true);

    // Pointer clicks on header buttons do not leave a ring either.
    const help = page.getByTestId("help-button");
    await help.click();
    await help.click();
    expect((await ring(help)).outline.startsWith("none")).toBe(true);
    await page.evaluate(() => {
      const store = (window as any).__VN_EDITOR_STORE__.getState();
      const theme = store.snapshot.theme;
      store.updateTheme({ ...theme, title: { ...theme.title, subtitle_text: { ...theme.title.subtitle_text, size: 33 } } });
    });
    const save = page.locator(".topbar button.primary");
    await expect(save).toBeEnabled();
    await save.click();
    expect((await ring(save)).outline.startsWith("none")).toBe(true);
  });
}
