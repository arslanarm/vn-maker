import { expect, test } from "@playwright/test";

// QA first run v2 (#rsu2fsbn): the editor's language and the new project's folder.

test("D5: on a first start the editor speaks the system's language", async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("seeded")) {
      localStorage.clear();
      localStorage.setItem("vn-mock-os-locale", "ru_RU.UTF-8");
      sessionStorage.setItem("seeded", "1");
    }
  });
  await page.goto("/");
  await expect(page.getByTestId("welcome-start-tutorial")).toContainText("Начать обучение");
  await expect(page.getByTestId("language-switch")).toHaveValue("ru");
  // A language the author picks stays, whatever the system says.
  await page.getByTestId("language-switch").selectOption("en");
  await page.reload();
  await expect(page.getByTestId("language-switch")).toHaveValue("en");
  await expect(page.getByTestId("welcome-start-tutorial")).not.toContainText("Начать обучение");
});

test("D5: a language chosen before is kept on a ru system", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("vn-mock-os-locale", "ru_RU.UTF-8");
    localStorage.setItem("vn-editor-locale", "en");
  });
  await page.goto("/");
  await expect(page.getByTestId("language-switch")).toHaveValue("en");
});

for (const locale of ["en", "ru"] as const) {
  test(`M6: a new project goes to Documents/VN-Maker, not /tmp (${locale})`, async ({ page }) => {
    await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
    await page.goto("/");
    await page.getByTestId("welcome-new-empty").click();
    const parent = page.getByTestId("welcome-parent");
    await expect(parent).toHaveValue("/home/artist/Documents/VN-Maker");
    await page.getByTestId("welcome-title").fill(locale === "ru" ? "Моя новелла" : "My novel");
    await page.getByRole("button", { name: locale === "ru" ? "Создать" : "Create" }).click();
    await expect(page.getByTestId("welcome-start-tutorial")).toHaveCount(0);
  });
}
