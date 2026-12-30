import { expect, test, type Page } from "@playwright/test";

// The «Step preview» row lies on top of the strip; the cards stay under it
// also after one of them was pressed (#uiv5zrc5).

const TEXT = {
  en: { open: "Open demo project" },
  ru: { open: "Открыть демо-проект" },
} as const;

/** What the row has over the strip's cards and buttons, and what of them the strip cuts off. */
const covered = (page: Page) =>
  page.evaluate(() => {
    const strip = document.querySelector('[data-testid="v2-strip"]')!;
    const seen = (selector: string, root: ParentNode = document) =>
      [...root.querySelectorAll<HTMLElement>(selector)].filter((node) => node.getBoundingClientRect().width > 0);
    const row = seen(".step-preview-bar :is(strong, button, select, span, p)").map((node) => node.getBoundingClientRect());
    const own = seen("button", strip);
    const frame = strip.getBoundingClientRect();
    const over = own.filter((node) => {
      const card = node.getBoundingClientRect();
      return row.some((part) => Math.min(part.right, card.right) - Math.max(part.left, card.left) > 0.5 && Math.min(part.bottom, card.bottom) - Math.max(part.top, card.top) > 0.5);
    });
    const cut = own.filter((node) => node.getBoundingClientRect().top < frame.top || node.getBoundingClientRect().bottom > frame.bottom);
    return { row: row.length > 0, cards: own.length > 0, over: over.map((node) => node.textContent), cut: cut.map((node) => node.textContent) };
  });

for (const locale of ["en", "ru"] as const) {
  for (const width of [900, 700, 1280]) {
    test(`the step preview row covers no card at ${width} px (${locale})`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
      await page.goto("/");
      await page.getByRole("button", { name: TEXT[locale].open }).click();
      const frame = page.getByTestId("preview-frame");
      await expect(frame).toHaveAttribute("data-still-settled", "1");
      const clear = { row: true, cards: true, over: [], cut: [] };
      expect(await covered(page)).toEqual(clear);
      for (const moment of ["moment-2", "moment-0"]) {
        await page.getByTestId(moment).click();
        await expect(page.getByTestId(moment)).toHaveClass(/active/);
        await expect(frame).toHaveAttribute("data-still-settled", "1");
        expect(await covered(page), moment).toEqual(clear);
      }
    });
  }
}
