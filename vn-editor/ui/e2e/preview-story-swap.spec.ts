// #k5szhpks: a theme edit reaches the player on the stage in place. A player
// that keeps the stage (`swap_keeps_stage`) shows it on "In game" at once, on
// the same scene; one from before it would lose the scene, so there the old
// picture stays until a page built with the edit has come. What the real player
// keeps is checked by scripts/smoke-web-player.mjs.
import { expect, test, type Page } from "@playwright/test";

type Lang = "en" | "ru";
type Win = { __VN_EDITOR_STORE__: { getState: () => any } };
const T = {
  en: { open: "Open demo project", screens: "Screens", game: "In-game" },
  ru: { open: "Открыть демо-проект", screens: "Экраны", game: "В игре" },
} as const;
const GAME_PAGE = /mock-player\/index\.html\?.*\bscreen=game\b/;

const frame = (page: Page) => page.locator('iframe[title="player-preview"]');
const player = (page: Page) => page.frameLocator('iframe[title="player-preview"]');

/** Opens "In game", holds back every later page of it and edits the theme. */
async function editInGame(page: Page, lang: Lang) {
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.goto("/");
  if (lang === "ru") await page.getByTestId("language-switch").selectOption("ru");
  await page.getByRole("button", { name: T[lang].open }).click();
  await page.getByRole("button", { name: T[lang].screens, exact: true }).click();
  await page.locator(".v2-screen-card", { hasText: T[lang].game }).first().click();
  await expect(frame(page)).toHaveAttribute("src", /screen=game/);
  await expect(frame(page)).toHaveAttribute("data-preview-ready", "1");
  await expect(player(page).locator('[data-mock-el="game.dialogue.text"]')).toBeVisible();
  await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-player", "ready");
  await page.route(GAME_PAGE, async (route) => {
    await held;
    await route.continue().catch(() => undefined);
  });
  const address = (await frame(page).getAttribute("src"))!;
  // Set again only by a look taken from here on.
  await player(page).locator("body").evaluate(() => { (window as any).__mockThemeTaken = false; });
  const asked = page.waitForRequest(GAME_PAGE);
  await page.evaluate(() => {
    const store = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    const theme = structuredClone(store.snapshot.theme ?? {});
    theme.dialogue = { ...theme.dialogue, box: { ...theme.dialogue?.box, opacity: 0.4 } };
    store.updateTheme(theme);
  });
  await asked;
  return { address, release };
}

for (const lang of ["en", "ru"] as Lang[]) {
  test(`${lang}: "In game" takes a theme edit in place and keeps its scene`, async ({ page }) => {
    const { address, release } = await editInGame(page, lang);
    // The edit is drawn while the new page is still on its way.
    await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-player", "ready");
    await expect(frame(page)).toHaveAttribute("src", address);
    await expect.poll(() => player(page).locator("body").evaluate(() => Boolean((window as any).__mockThemeTaken))).toBe(true);
    await expect(player(page).locator('[data-mock-el="game.dialogue.text"]')).toBeVisible();
    release();
    await expect(frame(page)).not.toHaveAttribute("src", address);
    await expect(player(page).locator('[data-mock-el="game.dialogue.text"]')).toBeVisible();
  });

  test(`${lang}: an older player that would lose the scene of "In game" is not given the edit in place`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("vn-mock-old-swap", "1"));
    const { address, release } = await editInGame(page, lang);
    await expect(frame(page)).toHaveAttribute("src", address);
    await expect(player(page).locator("body")).not.toHaveAttribute("data-mock-story-lost", "1");
    release();
    await expect(frame(page)).not.toHaveAttribute("src", address);
    await expect(player(page).locator("body")).not.toHaveAttribute("data-mock-story-lost", "1");
    await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-player", "ready");
  });
}
