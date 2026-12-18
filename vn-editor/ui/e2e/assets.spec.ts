import { expect, test } from "@playwright/test";

test("assets: import, use in a character, and refuse deleting a referenced file", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();

  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.getByRole("button", { name: "Pictures", exact: true }).click();
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByRole("menuitem", { name: "Import files…", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Import assets" });
  await dialog.getByLabel("Files").setInputFiles({
    name: "e2e.png",
    mimeType: "image/png",
    buffer: Buffer.from("89504e470d0a1a0a", "hex"),
  });
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.locator(".asset-card", { hasText: "e2e" })).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();

  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.getByRole("button", { name: "Characters", exact: true }).click();
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByRole("menuitem", { name: "New character", exact: true }).click();
  await page.getByTestId("add-expression-toggle").click();
  await page.getByLabel("New expression name").fill("logo");
  await page.getByRole("button", { name: "Choose New expression image" }).click();
  await page.getByRole("option", { name: "e2e.png" }).dblclick();
  await page.getByRole("button", { name: "Add expression" }).click();
  await expect(page.locator(".sprite-preview")).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".notice[role=\"status\"]")).toContainText("Saved");

  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.getByRole("button", { name: "Pictures", exact: true }).click();
  const card = page.locator(".asset-card", { hasText: "e2e" });
  await card.locator(".asset-card-pick").click();
  const detail = page.getByTestId("library-detail");
  await detail.getByRole("button", { name: "Delete" }).click();
  const warning = detail.locator(".reference-warning");
  await expect(warning).toBeVisible();
  // One line in the confirmation; the list of uses stays on the card (#dwdu8szq).
  await expect(warning.getByTestId("delete-used-count")).toHaveText("This file is used in 1 place.");
  await expect(warning.locator("li")).toHaveCount(0);
  await expect(detail.locator(".library-usage").getByText(/character/)).toBeVisible();
  await expect(detail.getByRole("button", { name: "Delete anyway" })).toBeVisible();
});


for (const locale of ["en", "ru"] as const) {
  test(`Library: Use own colour fits the character panel at 1280 (${locale})`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
    await page.goto("/");
    await page.getByRole("button", { name: locale === "ru" ? "Открыть демо-проект" : "Open demo project" }).click();
    await page.getByRole("button", { name: locale === "ru" ? "Библиотека" : "Library", exact: true }).click();
    await page.getByRole("button", { name: locale === "ru" ? "Персонажи" : "Characters", exact: true }).click();
    const clear = page.getByRole("button", { name: locale === "ru" ? "Убрать цвет" : "Clear colour", exact: true });
    if (await clear.count()) await clear.first().click();
    const use = page.getByRole("button", { name: locale === "ru" ? "Свой цвет" : "Use own colour", exact: true });
    await expect(use).toBeVisible();
    const box = await use.evaluate((element) => {
      const panel = element.closest(".library-detail-panel")!.getBoundingClientRect();
      const rect = element.getBoundingClientRect();
      return {
        fits: rect.left >= panel.left - 1 && rect.right <= panel.right + 1 && element.scrollWidth <= element.clientWidth + 1 && element.scrollHeight <= element.clientHeight + 1,
      };
    });
    expect(box.fits).toBe(true);
    await use.click();
    await expect(page.getByRole("button", { name: locale === "ru" ? "Убрать цвет" : "Clear colour", exact: true })).toBeVisible();
  });
}
