import { expect, test, type Locator, type Page } from "./test";
import { lastPlayerShown } from "./player-ready";

// The preview lies under the "Play from here" window and must not go on moving
// there (#tf3x9mm5). The host's side is src-tauri/src/game_window.rs, the
// player's is checked in scripts/smoke-web-player.mjs.

const inUse = (page: Page, on: boolean) =>
  page.evaluate((detail) => { window.dispatchEvent(new CustomEvent("mock-game-in-use", { detail })); }, on);

test("the previews rest while the game's window is in use, also one that loads meanwhile", async ({ page }) => {
  // Every player's page keeps the last word it got.
  await page.addInitScript(() => {
    if (window === window.top) return;
    window.addEventListener("message", ({ data }) => {
      if (data?.type === "vn-preview-rest") (window as unknown as { rest?: boolean }).rest = data.rest;
    });
  });
  const scene = page.locator('iframe[data-testid="preview-frame"]');
  const screen = page.locator('iframe[title="player-preview"]');
  const word = (player: Locator) => player.evaluate((frame: HTMLIFrameElement) =>
    (frame.contentWindow as unknown as { rest?: boolean }).rest ?? null);
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await lastPlayerShown(page);
  expect(await word(scene)).toBeNull();

  await inUse(page, true);
  await expect.poll(() => word(scene)).toBe(true);
  await inUse(page, false);
  await expect.poll(() => word(scene)).toBe(false);

  await inUse(page, true);
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await expect(screen).toHaveAttribute("data-preview-ready", "1");
  await expect.poll(() => word(screen)).toBe(true);
  await inUse(page, false);
  await expect.poll(() => word(screen)).toBe(false);
});
