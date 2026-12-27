// #43fneev6: «Сдвиг» / "Shift" is whole pixels. A drag writes integers; an old
// fractional shift is only shown rounded and stays as saved until edited.
import { expect, test, type Page } from "@playwright/test";
import { editInPreview } from "./preview";

type Lang = "en" | "ru";
type Win = { __VN_EDITOR_STORE__: { getState: () => any } };
const T = {
  en: { open: "Open demo project", screens: "Screens", shift: "Shift sideways" },
  ru: { open: "Открыть демо-проект", screens: "Экраны", shift: "Сдвиг вбок" },
} as const;

async function openTitle(page: Page, lang: Lang) {
  await page.goto("/");
  if (lang === "ru") await page.getByTestId("language-switch").selectOption("ru");
  await page.getByRole("button", { name: T[lang].open }).click();
  await page.getByRole("button", { name: T[lang].screens, exact: true }).click();
  await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
}

async function selectTitle(page: Page) {
  const text = page.frameLocator('iframe[title="player-preview"]').locator('[data-mock-text="title.title"]');
  await expect(text).toBeVisible();
  const box = (await text.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "title.title");
}

const stored = (page: Page) =>
  page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().snapshot.theme?.title?.title_positioning ?? null);
const dirty = (page: Page) => page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().dirty);

for (const lang of ["en", "ru"] as Lang[]) {
  test(`${lang}: dragging the title text writes a whole-pixel shift`, async ({ page }) => {
    await openTitle(page, lang);
    await selectTitle(page);
    const handle = (await page.getByTestId("visual-drag-move").boundingBox())!;
    await page.keyboard.down("Alt");
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    // An odd screen distance: ≈1.34 theme px per screen px in this preview.
    await page.mouse.move(handle.x + handle.width / 2 + 47, handle.y + handle.height / 2 + 23, { steps: 6 });
    await page.mouse.up();
    await page.keyboard.up("Alt");
    await expect.poll(() => stored(page)).not.toBeNull();
    const offset = (await stored(page)).offset;
    expect(Number.isInteger(offset.x) && Number.isInteger(offset.y), JSON.stringify(offset)).toBe(true);
    expect(offset.x).not.toBe(0);
    await expect(page.getByLabel(`${T[lang].shift} X`, { exact: true })).toHaveValue(String(offset.x));
    // An arrow key keeps it whole.
    await page.keyboard.press("ArrowRight");
    await expect.poll(async () => (await stored(page)).offset.x).toBe(offset.x + 1);
  });

  test(`${lang}: a saved fractional shift is shown rounded and left as it is`, async ({ page }) => {
    await openTitle(page, lang);
    // A project saved by an older editor: the shift has a fraction. Saved, so
    // the editor starts clean as if it had just opened it.
    await editInPreview(page, () => page.evaluate(async () => {
      const store = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
      const theme = structuredClone(store.snapshot.theme);
      theme.title = { ...(theme.title ?? {}), title_positioning: { anchor: "top_center", offset: { x: 105.642, y: -26.998 } } };
      store.updateTheme(theme);
      await (window as unknown as Win).__VN_EDITOR_STORE__.getState().save();
    }));
    await expect.poll(() => dirty(page)).toBe(false);
    // The "Saved" banner lies over the title's new place: close it first.
    const saved = page.locator('.notice[role="status"]');
    await saved.getByRole("button").click();
    await expect(saved).toHaveCount(0);
    await selectTitle(page);
    const x = page.getByLabel(`${T[lang].shift} X`, { exact: true });
    const y = page.getByLabel(`${T[lang].shift} Y`, { exact: true });
    await expect(x).toHaveValue("106");
    await expect(y).toHaveValue("-27");
    // Showing it wrote nothing.
    expect(await dirty(page)).toBe(false);
    expect((await stored(page)).offset).toEqual({ x: 105.642, y: -26.998 });
    // The first edit writes a whole number; the other axis stays as saved.
    await x.fill("40.4");
    await x.press("Enter");
    await expect.poll(async () => (await stored(page)).offset).toEqual({ x: 40, y: -26.998 });
    await expect(x).toHaveValue("40");
    expect(await dirty(page)).toBe(true);
  });
}

// The mock, not the editor (#zrjbtbe4): on a busy machine the page of the mock
// player loads in pieces. The theme must not reach it before its last script,
// which puts the title in its place and answers the editor's questions.
test("the mock player asks for its theme only when its page is all there", async ({ page }) => {
  await page.route("**/mock-player/late.js", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 700));
    await route.fulfill({ contentType: "text/javascript", body: "" });
  });
  await page.route("**/mock-player/index.html*", async (route) => {
    const response = await route.fetch();
    const html = await response.text();
    const last = html.lastIndexOf("<script>");
    await route.fulfill({ response, body: `${html.slice(0, last)}<script src="late.js"></script>${html.slice(last)}` });
  });
  await openTitle(page, "en");
  await editInPreview(page, () => page.evaluate(() => {
    const store = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    const theme = structuredClone(store.snapshot.theme);
    theme.title = { ...(theme.title ?? {}), title_positioning: { anchor: "top_center", offset: { x: 105, y: -26 } } };
    store.updateTheme(theme);
  }));
  await selectTitle(page);
});
