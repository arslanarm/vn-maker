import { expect, test, type Page } from "@playwright/test";

// My styles are kept by the editor between sessions (the mock keeps them in
// localStorage, the desktop app in its data folder), not in the project.

const TEXT = {
  en: { open: "Open demo project", screens: "Screens", styles: "Styles", saveDialog: "Save my style…", kept: "is in My styles", newer: "newer",
    deleteQuestion: "Delete “Night Shift” from My styles? It will be gone in every project. This can't be undone.", trying: "Trying on style “Night Shift”" },
  ru: { open: "Открыть демо-проект", screens: "Экраны", styles: "Стили", saveDialog: "Сохранить мой стиль…", kept: "в «Моих стилях»", newer: "нов",
    deleteQuestion: "Удалить «Night Shift» из «Моих стилей»? Он пропадёт во всех проектах. Это нельзя отменить.", trying: "Примеряем стиль «Night Shift»" },
} as const;

async function openGallery(page: Page, locale: "en" | "ru") {
  const text = TEXT[locale];
  await page.getByRole("button", { name: text.open }).click();
  await page.getByRole("button", { name: text.screens, exact: true }).click();
  await page.getByRole("button", { name: text.styles, exact: true }).click();
  await expect(page.getByTestId("style-gallery")).toBeVisible();
}

for (const locale of ["en", "ru"] as const) {
  const text = TEXT[locale];

  test(`a saved style is still in My styles after a restart, and gone after Delete (${locale})`, async ({ page }) => {
    await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
    await page.goto("/");
    await openGallery(page, locale);
    await expect(page.getByTestId("style-my-empty")).toBeVisible();

    await page.getByTestId("style-save-open").click();
    await expect(page.getByRole("dialog", { name: text.saveDialog })).toBeVisible();
    await page.getByTestId("style-save-name").fill("Night Shift");
    await page.getByTestId("style-save-submit").click();
    await expect(page.getByTestId("style-status")).toContainText(text.kept);
    await expect(page.getByTestId("style-card-night_shift")).toBeVisible();
    // The try-on bar quotes the name the way the language does.
    await expect(page.getByTestId("style-tryon-bar")).toContainText(text.trying);

    // A new session: the editor starts again and the style is still there.
    await page.reload();
    await openGallery(page, locale);
    await expect(page.getByTestId("style-my-styles").getByTestId("style-card-night_shift")).toContainText("Night Shift");
    await expect(page.getByTestId("style-card-night_shift")).toHaveAttribute("data-style-local", "1");

    // Delete asks first: the style is shared by every project and can't be brought back.
    await page.getByTestId("style-delete-night_shift").click();
    const ask = page.getByRole("alertdialog");
    await expect(page.getByRole("alertdialog", { name: text.deleteQuestion, exact: true })).toBeVisible();
    await expect(page.getByTestId("style-delete-cancel")).toBeFocused();
    // Delete can't be undone, so it looks dangerous: red text and outline, red fill when pointed at.
    const danger = page.getByTestId("style-delete-confirm");
    const look = () => danger.evaluate((node) => {
      const css = getComputedStyle(node);
      return { color: css.color, border: css.borderTopColor, background: css.backgroundColor, height: Math.round(node.getBoundingClientRect().height) };
    });
    expect(await look()).toMatchObject({ color: "rgb(255, 117, 102)", border: "rgb(255, 117, 102)", height: 26 });
    await danger.hover();
    await expect.poll(async () => (await look()).background).toBe("rgb(74, 33, 29)");
    expect(await page.getByTestId("style-delete-cancel").evaluate((node) => getComputedStyle(node).color)).not.toBe("rgb(255, 117, 102)");
    await page.getByTestId("style-delete-cancel").click();
    await expect(ask).toHaveCount(0);
    await expect(page.getByTestId("style-card-night_shift")).toBeVisible();
    await expect(page.getByTestId("style-delete-night_shift")).toBeFocused();

    // Escape is Cancel too.
    await page.getByTestId("style-delete-night_shift").click();
    await expect(ask).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(ask).toHaveCount(0);
    await expect(page.getByTestId("style-card-night_shift")).toBeVisible();

    // Cancel didn't touch the stored file.
    await page.reload();
    await openGallery(page, locale);
    await expect(page.getByTestId("style-card-night_shift")).toBeVisible();

    await page.getByTestId("style-delete-night_shift").click();
    await page.getByTestId("style-delete-confirm").click();
    await expect(ask).toHaveCount(0);
    await expect(page.getByTestId("style-card-night_shift")).toHaveCount(0);
    await page.reload();
    await openGallery(page, locale);
    await expect(page.getByTestId("style-card-night_shift")).toHaveCount(0);
    await expect(page.getByTestId("style-my-empty")).toBeVisible();
  });

  test(`a broken or newer stored style shows as an error and doesn't hide the others (${locale})`, async ({ page }) => {
    await page.addInitScript((lang) => {
      localStorage.setItem("vn-editor-locale", lang);
      localStorage.setItem("vn-editor-my-styles", JSON.stringify({
        "broken.vnstyle.json": "{",
        "future.vnstyle.json": JSON.stringify({ style_version: 1, theme_version: 999, id: "future", name: "Future", license: "MIT", theme: {} }),
        "fine.vnstyle.json": JSON.stringify({ style_version: 1, id: "fine", name: "Fine", license: "MIT", theme: { dialogue: { box: { color: "#112233" } } } }),
      }));
    }, locale);
    await page.goto("/");
    await openGallery(page, locale);
    await expect(page.getByTestId("style-card-fine")).toContainText("Fine");
    await expect(page.getByTestId("style-stored-error-broken.vnstyle.json")).toBeVisible();
    const future = page.getByTestId("style-stored-error-future.vnstyle.json");
    await expect(future).toContainText("future.vnstyle.json");
    await expect(future.getByRole("alert")).toContainText(text.newer);
  });
}
