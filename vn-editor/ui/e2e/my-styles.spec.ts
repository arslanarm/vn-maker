import { expect, test, type Page } from "@playwright/test";

// My styles are kept by the editor between sessions (the mock keeps them in
// localStorage, the desktop app in its data folder), not in the project.

const TEXT = {
  en: { open: "Open demo project", screens: "Screens", styles: "Styles", saveDialog: "Save my style…", kept: "is in My styles", newer: "newer" },
  ru: { open: "Открыть демо-проект", screens: "Экраны", styles: "Стили", saveDialog: "Сохранить мой стиль…", kept: "в «Моих стилях»", newer: "нов" },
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

    // A new session: the editor starts again and the style is still there.
    await page.reload();
    await openGallery(page, locale);
    await expect(page.getByTestId("style-my-styles").getByTestId("style-card-night_shift")).toContainText("Night Shift");
    await expect(page.getByTestId("style-card-night_shift")).toHaveAttribute("data-style-local", "1");

    await page.getByTestId("style-delete-night_shift").click();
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
