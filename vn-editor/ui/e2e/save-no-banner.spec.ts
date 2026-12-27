// #xxy9c2rp: a save shows no banner over the preview (the status bar says
// "Saved"); information notices close by themselves, hold while the pointer is
// over one of their buttons or the focus is inside, and let clicks through.
// Errors stay until they are closed.
import { expect, test, type Page } from "@playwright/test";
import { editInPreview, saveAndWait } from "./preview";

type Lang = "en" | "ru";
type Win = { __VN_EDITOR_STORE__: { getState: () => any; setState: (value: any) => void } };
const T = {
  en: { open: "Open demo project", screens: "Screens", save: "Save", saved: "Saved", dismiss: "Dismiss", saveError: /couldn’t|can’t|failed|save/i },
  ru: { open: "Открыть демо-проект", screens: "Экраны", save: "Сохранить", saved: "Сохранено", dismiss: "Скрыть", saveError: /сохран/i },
} as const;

async function openTitle(page: Page, lang: Lang) {
  await page.goto("/");
  if (lang === "ru") await page.getByTestId("language-switch").selectOption("ru");
  await page.getByRole("button", { name: T[lang].open }).click();
  await page.getByRole("button", { name: T[lang].screens, exact: true }).click();
  await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
}

const titleText = (page: Page) => page.frameLocator('iframe[title="player-preview"]').locator('[data-mock-text="title.title"]');
const selected = (page: Page) => page.getByTestId("visual-outline-selected");

async function showNotice(page: Page, text: string, tone: "info" | "error") {
  await page.evaluate(({ text, tone }) => {
    (window as unknown as Win).__VN_EDITOR_STORE__.setState({ notice: text, noticeKey: null, noticeTone: tone });
  }, { text, tone });
}

/** A theme edit, so Save has something to write. */
async function editTheme(page: Page) {
  await editInPreview(page, () => page.evaluate(() => {
    const store = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    const theme = structuredClone(store.snapshot.theme);
    theme.title = { ...(theme.title ?? {}), background_color: "#203040" };
    store.updateTheme(theme);
  }));
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().dirty)).toBe(true);
}

for (const lang of ["en", "ru"] as Lang[]) {
  const l = T[lang];

  test(`${lang}: right after Save a click on the title selects it; no banner, the status bar says Saved`, async ({ page }) => {
    await openTitle(page, lang);
    await editTheme(page);
    const status = page.getByTestId("save-status");
    await expect(status).toHaveAttribute("role", "status");
    await saveAndWait(page, () => page.locator("header").getByRole("button", { name: l.save, exact: true }).click());
    await expect(status).toHaveText(l.saved);
    await expect(status).toHaveClass(/flash/);
    await expect(page.locator(".v2-banners .notice")).toHaveCount(0);
    // The click that the "Saved" banner used to swallow.
    await expect(titleText(page)).toBeVisible();
    const box = (await titleText(page).boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(selected(page)).toHaveAttribute("data-visual-element-id", "title.title");
    // The highlight goes after about a second; the text stays.
    await expect(status).not.toHaveClass(/flash/);
    await expect(status).toHaveText(l.saved);
  });

  test(`${lang}: a failed save still shows its error and the status bar does not say Saved`, async ({ page }) => {
    await openTitle(page, lang);
    await editTheme(page);
    await page.evaluate(() => {
      const store = (window as unknown as Win).__VN_EDITOR_STORE__;
      const api = store.getState().api;
      store.setState({ api: { ...api, async projectSave() { throw { code: "io.save", params: {}, message: "raw save failure" }; } } });
    });
    await page.locator("header").getByRole("button", { name: l.save, exact: true }).click();
    const error = page.locator(".v2-banners .error");
    await expect(error).toBeVisible();
    await expect(page.getByTestId("save-status")).not.toHaveText(l.saved);
    await expect.poll(() => page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().saveCount)).toBe(0);
  });

  test(`${lang}: an information notice lets a click beside its button reach the preview`, async ({ page }) => {
    await openTitle(page, lang);
    await expect(titleText(page)).toBeVisible();
    // Long enough to lie over the title, as the "Saved" banner did.
    await showNotice(page, "The theme was updated. ".repeat(18), "info");
    const notice = page.getByTestId("info-notice");
    await expect(notice).toBeVisible();
    const n = (await notice.boundingBox())!;
    const close = (await notice.getByRole("button", { name: l.dismiss }).boundingBox())!;
    const title = (await titleText(page).boundingBox())!;
    // A point on the title and on the notice's text, away from its button.
    const left = Math.max(n.x, title.x);
    const right = Math.min(n.x + n.width, title.x + title.width, close.x - 4);
    const top = Math.max(n.y, title.y);
    const bottom = Math.min(n.y + n.height, title.y + title.height);
    expect(right > left && bottom > top, "the notice lies over the title").toBe(true);
    const x = (left + right) / 2;
    const y = (top + bottom) / 2;
    const inside = await page.evaluate(({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest("[data-testid=info-notice]")), { x, y });
    expect(inside).toBe(false);
    await page.mouse.click(x, y);
    await expect(selected(page)).toHaveAttribute("data-visual-element-id", "title.title");
    await expect(notice).toBeVisible();
    // Its own button still works.
    await notice.getByRole("button", { name: l.dismiss }).click();
    await expect(notice).toHaveCount(0);
  });

  test(`${lang}: an information notice closes by itself, holds under the pointer on its button and with the focus; an error stays`, async ({ page }) => {
    await openTitle(page, lang);
    await page.clock.install();
    const notice = page.getByTestId("info-notice");

    // By itself, after about 4 s.
    await showNotice(page, "Element added.", "info");
    await expect(notice).toBeVisible();
    await page.clock.runFor(4100);
    await expect(notice).toHaveCount(0);

    // Held while the pointer is over its button; counts again once it leaves.
    await showNotice(page, "Element added again.", "info");
    await notice.getByRole("button", { name: l.dismiss }).hover();
    await page.clock.runFor(10_000);
    await expect(notice).toBeVisible();
    await page.mouse.move(5, 700);
    await page.clock.runFor(3000);
    await expect(notice).toBeVisible();
    await page.clock.runFor(1100);
    await expect(notice).toHaveCount(0);

    // Held while the focus is inside.
    await showNotice(page, "Element added a third time.", "info");
    await notice.getByRole("button", { name: l.dismiss }).focus();
    await page.clock.runFor(10_000);
    await expect(notice).toBeVisible();
    await notice.getByRole("button", { name: l.dismiss }).blur();
    await page.clock.runFor(4100);
    await expect(notice).toHaveCount(0);

    // An error does not close by itself.
    await showNotice(page, "Autosave could not write a backup copy.", "error");
    const error = page.locator(".v2-banners .notice.notice-error");
    await expect(error).toBeVisible();
    await page.clock.runFor(30_000);
    await expect(error).toBeVisible();
    await error.getByRole("button", { name: l.dismiss }).click();
    await expect(error).toHaveCount(0);
  });
}
