// #3p9cf74n: after an edit of the theme the Screens preview loads a new player.
// Until its page has come, the player before it is still in the frame and
// answers the overlay. The answers of each player carry its own count of states
// (`revision`), and a new player counts from the start again. The overlay must
// not hold the new player's answers against the old one's count: a click on the
// title then selected nothing, and went on selecting nothing until a restart.
//
// The mock player of a screen never counts past 1, so the first player here is
// given a higher count, as a real player has after a few states.
import { expect, test, type Page } from "@playwright/test";

const PAGE = /mock-player\/index\.html/;

type Lang = "en" | "ru";
type Win = { __VN_EDITOR_STORE__: { getState: () => any } };
const T = {
  en: { open: "Open demo project", screens: "Screens" },
  ru: { open: "Открыть демо-проект", screens: "Экраны" },
} as const;

const frame = (page: Page) => page.locator('iframe[title="player-preview"]');
const titleText = (page: Page) => page.frameLocator('iframe[title="player-preview"]').locator('[data-mock-text="title.title"]');
const selected = (page: Page) => page.getByTestId("visual-outline-selected");
const overlay = (page: Page) => page.getByTestId("visual-overlay");

async function clickTitle(page: Page) {
  await expect(titleText(page)).toBeVisible();
  const box = (await titleText(page).boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

for (const lang of ["en", "ru"] as Lang[]) {
  test(`${lang}: the first click after a theme edit selects the title, though the new player counts from the start`, async ({ page }) => {
    let pages = 0;
    let arrive = () => {};
    const held = new Promise<void>((resolve) => { arrive = resolve; });
    await page.route(PAGE, async (route) => {
      pages += 1;
      if (pages === 1) {
        // The first player has shown a few states already.
        const response = await route.fetch();
        const body = (await response.text()).replace("let revision = 1;", "let revision = 3;");
        await route.fulfill({ response, body });
        return;
      }
      // The new player's page comes only when the test lets it.
      await held;
      await route.continue().catch(() => undefined);
    });

    await page.goto("/");
    if (lang === "ru") await page.getByTestId("language-switch").selectOption("ru");
    await page.getByRole("button", { name: T[lang].open }).click();
    await page.getByRole("button", { name: T[lang].screens, exact: true }).click();
    await expect(overlay(page)).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
    expect(pages).toBe(1);
    // The first player answers clicks.
    await clickTitle(page);
    await expect(selected(page)).toHaveAttribute("data-visual-element-id", "title.title");
    await page.keyboard.press("Escape");
    await expect(selected(page)).toHaveCount(0);

    const before = await frame(page).getAttribute("src");
    await page.evaluate(() => {
      const store = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
      const theme = structuredClone(store.snapshot.theme ?? {});
      theme.title = { ...(theme.title ?? {}), background_color: "#203040" };
      store.updateTheme(theme);
    });
    await expect(frame(page)).not.toHaveAttribute("src", before!);
    expect(pages).toBe(2);
    // The overlay has started again, and the old player, still in the frame,
    // has answered it.
    await expect(overlay(page)).toHaveAttribute("data-visual-supported", "1");

    arrive();
    await expect(frame(page)).toHaveAttribute("data-preview-ready", "1");
    await expect.poll(() => frame(page).evaluate((element: HTMLIFrameElement) => element.contentWindow?.location.href ?? "")).not.toBe(before);
    await expect(titleText(page)).toBeVisible();

    // The first click once the preview is shown again.
    await clickTitle(page);
    await expect(selected(page)).toHaveAttribute("data-visual-element-id", "title.title");
    // And the clicks after it.
    await page.keyboard.press("Escape");
    await expect(selected(page)).toHaveCount(0);
    await clickTitle(page);
    await expect(selected(page)).toHaveAttribute("data-visual-element-id", "title.title");
  });
}
