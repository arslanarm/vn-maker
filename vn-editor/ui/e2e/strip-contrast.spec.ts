import { expect, test, type Page } from "@playwright/test";

// #cy9e4fyb (QA P2-2): the step cards in the strip stay readable under every
// built-in style. Their words are the editor's, in its own colours: text
// against what is drawn behind it is at least 4.5:1, in the compact strip and
// in the roomy one.

const STYLES = ["classic_night", "paper", "high_contrast", "warm_ink", "arcade_blue", "mono"];

async function applyStyle(page: Page, id: string) {
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.getByRole("button", { name: "Styles", exact: true }).click();
  const detail = page.getByTestId("style-detail");
  await expect(async () => {
    const current = await detail.evaluateAll((nodes) => nodes[0]?.getAttribute("data-style-id") ?? null);
    if (current !== id) await page.getByTestId(`style-card-${id}`).locator("button.style-card-main").click();
    await expect(detail).toHaveAttribute("data-style-id", id, { timeout: 1500 });
  }).toPass({ timeout: 10_000 });
  await expect(page.getByTestId("style-apply")).toBeEnabled();
  await page.getByTestId("style-apply").click();
  await expect(page.getByTestId("style-tryon-bar")).toHaveCount(0);
  await page.getByRole("button", { name: "Scenes", exact: true }).click();
}

/** Each card's words: their contrast against the colour behind them, and
 * whether they are the top thing where they are drawn. */
async function cardText(page: Page) {
  return page.locator(".v2-moment-card").evaluateAll((cards) => {
    const rgba = (value: string) => {
      const m = value.match(/rgba?\(([^)]+)\)/);
      if (!m) return [0, 0, 0, 0];
      const parts = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
      return [parts[0], parts[1], parts[2], parts.length > 3 ? parts[3] : 1];
    };
    const lum = ([r, g, b]: number[]) => {
      const c = [r, g, b].map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    };
    const behind = (node: Element | null): number[] => {
      for (let el = node; el; el = el.parentElement) {
        const bg = rgba(getComputedStyle(el).backgroundColor);
        if (bg[3] >= 0.99) return bg;
        if (bg[3] > 0) throw new Error(`see-through background behind card text: ${getComputedStyle(el).backgroundColor}`);
      }
      return [255, 255, 255, 1];
    };
    return cards.map((card) => {
      const tx = card.querySelector(".v2-moment-tx") as HTMLElement;
      const box = tx.getBoundingClientRect();
      const top = document.elementFromPoint(box.x + Math.min(8, box.width / 2), box.y + box.height / 2);
      const fg = lum(rgba(getComputedStyle(tx).color));
      const bg = lum(behind(tx));
      return {
        text: tx.textContent ?? "",
        visible: box.width > 20 && box.height > 8,
        onTop: Boolean(top && tx.contains(top)),
        contrast: (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05),
      };
    });
  });
}

for (const size of [{ width: 1280, height: 800, name: "compact" }, { width: 1600, height: 1000, name: "roomy" }]) {
  test(`strip card words are readable under every built-in style (${size.name})`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto("/");
    await page.getByRole("button", { name: "Open demo project" }).click();
    await expect(page.getByTestId("moment-0")).toBeVisible();
    for (const id of STYLES) {
      await applyStyle(page, id);
      await expect(page.getByTestId("moment-0")).toBeVisible();
      // The stills of the new style are drawn.
      await expect(page.locator('.v2-moment-card [data-still="1"]').first()).toBeAttached({ timeout: 15_000 });
      const cards = await cardText(page);
      expect(cards.length, id).toBeGreaterThan(1);
      for (const card of cards) {
        expect(card.visible, `${id}: ${card.text}`).toBe(true);
        expect(card.onTop, `${id}: ${card.text}`).toBe(true);
        expect(card.contrast, `${id}: ${card.text}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
}
