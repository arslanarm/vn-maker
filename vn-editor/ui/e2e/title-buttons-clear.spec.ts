import { expect, test, type Page } from "@playwright/test";
import { editInPreview } from "./preview";

// #d6kzudmv: the title's buttons never cover its heading. The mock follows the
// player's `title_stack`; the browser preview shows at most 7 buttons (no Quit).

type Title = { button_position: { x: number; y: number }; button_gap: number; button_width: number };
type Win = Window & { __VN_EDITOR_STORE__: { getState(): { snapshot: { theme: { title: Title } }; updateTheme(theme: unknown): void } } };
type Box = { top: number; bottom: number; left: number; right: number };

async function openTitle(page: Page) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(() => localStorage.setItem("vn-editor-locale", "en"));
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.locator(".rail").getByRole("button", { name: "Screens", exact: true }).click();
  await expect(preview(page).locator("[data-mock-title-button]")).toHaveCount(7);
  await expect(preview(page).locator("#mock-title-divider")).toBeAttached();
}

const preview = (page: Page) => page.frameLocator('iframe[title="player-preview"]');

const setTitle = (page: Page, patch: Partial<Title>) =>
  editInPreview(page, () => page.evaluate((patch) => {
    const state = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    const theme = state.snapshot.theme;
    state.updateTheme({ ...theme, title: { ...theme.title, ...patch } });
  }, patch));

/** Drawn boxes in pixels of a 720-high stage. */
const drawn = (page: Page) =>
  preview(page).locator("#still-stage").evaluate((stage) => {
    const frame = stage.getBoundingClientRect();
    const unit = 720 / frame.height;
    const box = (node: Element) => {
      const at = node.getBoundingClientRect();
      return { top: (at.top - frame.top) * unit, bottom: (at.bottom - frame.top) * unit, left: (at.left - frame.left) * unit, right: (at.right - frame.left) * unit };
    };
    return {
      buttons: Array.from(stage.querySelectorAll("[data-mock-title-button]"), box),
      line: box(stage.querySelector("#mock-title-divider")!),
      subtitle: box(stage.querySelector('[data-mock-text="title.subtitle"]')!),
    };
  }) as Promise<{ buttons: Box[]; line: Box; subtitle: Box }>;

const gaps = (buttons: Box[]) => buttons.slice(1).map((button, i) => button.top - buttons[i].bottom);

test("seven buttons that fit stay where the theme puts them", async ({ page }) => {
  await openTitle(page);
  const { button_position: place, button_gap: gap } = await page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().snapshot.theme.title);
  const { buttons } = await drawn(page);
  expect(buttons[0].top).toBeCloseTo(720 * place.y - (7 * 52 + 6 * gap) / 2, 0);
  for (const shown of gaps(buttons)) expect(shown).toBeCloseTo(gap, 0);
});

test("buttons over the heading move under it, then their gaps shrink", async ({ page }) => {
  await openTitle(page);
  await setTitle(page, { button_position: { x: 0.5, y: 0.45 } });
  const moved = await drawn(page);
  expect(moved.buttons[0].top).toBeCloseTo(moved.line.bottom + 8, 0);
  for (const shown of gaps(moved.buttons)) expect(shown).toBeCloseTo(16, 0);

  await setTitle(page, { button_gap: 40 });
  const tight = await drawn(page);
  expect(tight.buttons[0].top).toBeCloseTo(tight.line.bottom + 8, 0);
  expect(tight.buttons[6].bottom).toBeCloseTo(708, 0);
  expect(tight.buttons[6].bottom - tight.buttons[6].top).toBeCloseTo(52, 0);
  for (const shown of gaps(tight.buttons)) expect(shown).toBeLessThan(40);
});

test("a column beside the heading stays, though the line crosses it", async ({ page }) => {
  await openTitle(page);
  await setTitle(page, { button_position: { x: 0.12, y: 0.45 }, button_width: 220 });
  const { buttons, line, subtitle } = await drawn(page);
  expect(buttons[0].right).toBeLessThan(subtitle.left);
  expect(buttons[0].top).toBeCloseTo(720 * 0.45 - (7 * 52 + 6 * 16) / 2, 0);
  expect(buttons[0].top).toBeLessThan(line.top);
});
