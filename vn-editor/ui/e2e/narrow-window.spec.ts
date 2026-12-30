import { expect, test, type Page } from "@playwright/test";

// Windows up to 900 px wide: one column that scrolls as a whole (#b62xj78i).

const TEXT = {
  en: { open: "Open demo project", sections: ["Scenes", "Map", "Screens", "Library", "Project", "Problems"] },
  ru: { open: "Открыть демо-проект", sections: ["Сцены", "Карта", "Экраны", "Библиотека", "Проект", "Проблемы"] },
} as const;
type Locale = keyof typeof TEXT;
const LOCALES = ["en", "ru"] as const;
const SIZES = [{ width: 900, height: 800 }, { width: 683, height: 768 }];

async function openDemo(page: Page, locale: Locale, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
  await page.goto("/");
  await page.getByRole("button", { name: TEXT[locale].open }).click();
  await expect(page.getByTestId("preview-frame")).toHaveAttribute("data-still-settled", "1");
}

/** A click with the mouse where the section's button is, without scrolling to it. */
async function pressSection(page: Page, name: string) {
  const button = page.locator(".rail").getByRole("button", { name, exact: true });
  const box = (await button.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(button).toHaveClass(/active/);
}

for (const locale of LOCALES) {
  for (const size of SIZES) {
    const at = `at ${size.width}×${size.height} (${locale})`;

    test(`every section is one click away from every other ${at}`, async ({ page }) => {
      await openDemo(page, locale, size);
      const names = TEXT[locale].sections;
      for (const from of names) {
        await pressSection(page, from);
        const row = await page.locator(".rail button").evaluateAll((buttons) =>
          buttons.map((button) => {
            const box = button.getBoundingClientRect();
            const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
            return box.width >= 40 && box.left >= 0 && box.right <= innerWidth && button.contains(top);
          }));
        expect(row, from).toEqual(names.map(() => true));
      }
    });
  }
}
