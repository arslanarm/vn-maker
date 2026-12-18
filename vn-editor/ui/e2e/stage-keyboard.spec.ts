import { expect, test, type Page } from "@playwright/test";

// F8 and F24 of reports/qa-stage-editing: the keyboard reaches the panel of the
// thing selected on the stage, and comes back; Esc outside the stage.

type EditorState = { sceneId: string; visualSelectedId: string | null };
const selectedId = (page: Page) =>
  page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: { getState(): EditorState } }).__VN_EDITOR_STORE__.getState().visualSelectedId);

const LOCALES = [
  { locale: "en", open: "Open demo project" },
  { locale: "ru", open: "Открыть демо-проект" },
] as const;

async function openStage(page: Page, locale: string, open: string) {
  await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
  await page.goto("/");
  await page.getByRole("button", { name: open }).click();
  await page.waitForFunction(() =>
    Boolean((window as unknown as { __VN_EDITOR_STORE__?: { getState(): EditorState } }).__VN_EDITOR_STORE__?.getState().sceneId),
  );
  await page.getByTestId("moment-0").click();
  const stage = page.getByTestId("story-stage");
  await expect(stage).toHaveAttribute("data-stage-mode", "live", { timeout: 30_000 });
  await expect(page.locator('[data-stage-item="game.sprite.anna"]')).toBeAttached();
  return stage;
}

const anna = (page: Page) => page.locator('[data-stage-item="game.sprite.anna"]');
const inPanel = (page: Page) => page.evaluate(() => Boolean(document.activeElement?.closest(".v2-panel")));
const inRegion = (page: Page, selector: string) =>
  page.evaluate((sel) => Boolean(document.activeElement?.closest(sel)), selector);

for (const { locale, open } of LOCALES) {
  test(`${locale}: Tab after the last thing on the stage goes to its panel and Shift+Tab comes back`, async ({ page }) => {
    const stage = await openStage(page, locale, open);
    await anna(page).focus();
    const count = Number(await stage.getAttribute("data-stage-items"));
    let last: string | null = null;
    for (let i = 0; i < count + 1 && !(await inPanel(page)); i += 1) {
      last = await selectedId(page);
      await page.keyboard.press("Tab");
    }
    expect(await inPanel(page)).toBe(true);
    await expect(page.getByTestId("stage-inspector").or(page.locator(".v2-panel .stage-theme")).first()).toBeVisible();
    // The selection stays while the panel has the focus.
    expect(await selectedId(page)).toBe(last);
    await page.keyboard.press("Shift+Tab");
    await expect(page.locator(`[data-stage-item="${last}"]`)).toBeFocused();
    expect(await selectedId(page)).toBe(last);
  });

  test(`${locale}: Esc in the panel goes back to the selected thing and keeps it`, async ({ page }) => {
    await openStage(page, locale, open);
    await anna(page).focus();
    await page.keyboard.press("Enter");
    expect(await inPanel(page)).toBe(true);
    await page.keyboard.press("Escape");
    await expect(anna(page)).toBeFocused();
    expect(await selectedId(page)).toBe("game.sprite.anna");
    // On the stage Esc still lets go, as before.
    await page.keyboard.press("Escape");
    expect(await selectedId(page)).toBeNull();
  });

  test(`${locale}: F6 goes stage → strip → panel → top bar and Shift+F6 back`, async ({ page }) => {
    await openStage(page, locale, open);
    await anna(page).focus();
    await page.keyboard.press("F6");
    expect(await inRegion(page, ".v2-strip")).toBe(true);
    await page.keyboard.press("F6");
    expect(await inRegion(page, ".v2-panel")).toBe(true);
    await page.keyboard.press("F6");
    expect(await inRegion(page, ".topbar")).toBe(true);
    await page.keyboard.press("F6");
    await expect(anna(page)).toBeFocused();
    await page.keyboard.press("Shift+F6");
    expect(await inRegion(page, ".topbar")).toBe(true);
    expect(await selectedId(page)).toBe("game.sprite.anna");
  });

  test(`${locale}: Esc after clicking a moment card clears the selection`, async ({ page }) => {
    await openStage(page, locale, open);
    await anna(page).focus();
    expect(await selectedId(page)).toBe("game.sprite.anna");
    await page.getByTestId("moment-0").click();
    expect(await inRegion(page, ".v2-strip")).toBe(true);
    expect(await selectedId(page)).toBe("game.sprite.anna");
    await page.keyboard.press("Escape");
    await expect.poll(() => selectedId(page)).toBeNull();
  });
}
