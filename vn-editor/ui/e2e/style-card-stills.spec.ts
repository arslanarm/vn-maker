import { expect, test, type Page } from "@playwright/test";

// #cy9e4fyb (QA P2-5): every style card shows one kind of picture — the
// project's screen in that style, drawn by the player. Until it comes, a
// stand-in in the style's own colours, with no words, shimmers; when it can't
// come, the stand-in stays, without the shimmer. Pictures are kept between
// visits and redrawn after the theme changes.

type Store = { getState(): { snapshot: { theme: Record<string, any> | null } | null; updateTheme(theme: Record<string, any>): void } };

async function openStyles(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.getByRole("button", { name: "Styles", exact: true }).click();
  await expect(page.locator(".style-card-thumb")).toHaveCount(6);
  await page.mouse.move(1, 1);
}

async function allStills(page: Page) {
  for (const card of await page.locator(".style-card-thumb").all()) {
    await card.scrollIntoViewIfNeeded();
    await expect(card).toHaveAttribute("data-still", "1", { timeout: 15_000 });
  }
}

/** Holds the player's answers to screen stills until `release()`; or refuses them. */
async function holdStills(page: Page, mode: "hold" | "refuse") {
  await page.route("**/mock-player/index.html*", async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(
      "const what = describe(data);",
      mode === "refuse"
        ? "const what = typeof data.screen === 'string' ? null : describe(data);"
        : "if (typeof data.screen === 'string') await (window.parent.__holdStills || Promise.resolve()); const what = describe(data);",
    );
    await route.fulfill({ response, body });
  });
  if (mode === "hold") {
    await page.addInitScript(() => {
      (window as any).__holdStills = new Promise((done) => ((window as any).__releaseStills = done));
    });
  }
}

test("while its still is on the way, a card shows the style's colours, no words, and shimmers", async ({ page }) => {
  await holdStills(page, "hold");
  await openStyles(page);
  const paper = page.getByTestId("style-card-paper").locator(".style-card-thumb");
  await expect(paper).toHaveAttribute("data-still", "0");
  const drawn = page.getByTestId("style-thumb-drawn-paper");
  await expect(drawn).toBeVisible();
  await expect(drawn).toHaveText("");
  expect(await drawn.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(232, 220, 198)");
  expect(await drawn.evaluate((el) => getComputedStyle(el, "::after").animationName)).toBe("style-thumb-shimmer");
  await expect(paper).not.toHaveAttribute("data-still-failed", "1");
  // The stills come: one kind of picture on every card.
  await page.evaluate(() => (window as any).__releaseStills());
  await allStills(page);
  await expect(page.locator(".style-thumb-drawn")).toHaveCount(0);
});

test("a still that can't come leaves the stand-in, without the shimmer", async ({ page }) => {
  await holdStills(page, "refuse");
  await openStyles(page);
  const paper = page.getByTestId("style-card-paper").locator(".style-card-thumb");
  await expect(paper).toHaveAttribute("data-still-failed", "1", { timeout: 15_000 });
  await expect(paper).toHaveAttribute("data-still", "0");
  const drawn = page.getByTestId("style-thumb-drawn-paper");
  await expect(drawn).toHaveText("");
  expect(await drawn.evaluate((el) => getComputedStyle(el, "::after").display)).toBe("none");
});

test("pictures stay between visits and are redrawn after the theme changes", async ({ page }) => {
  await openStyles(page);
  await allStills(page);
  const sources = () => page.locator(".style-card-thumb img").evaluateAll((images) => images.map((image) => (image as HTMLImageElement).src));
  const before = await sources();
  // Back to the gallery: the same pictures at once, no stand-ins in between.
  await page.getByRole("button", { name: "Design", exact: true }).click();
  await page.getByRole("button", { name: "Styles", exact: true }).click();
  const shown = await page.locator(".style-card-thumb").evaluateAll((cards) => cards.map((card) => card.getAttribute("data-still")));
  expect(shown).toEqual(Array(6).fill("1"));
  expect(await sources()).toEqual(before);
  // The artist edits the theme: the cards are drawn again.
  await page.evaluate(() => {
    const state = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
    const theme = state.snapshot!.theme!;
    state.updateTheme({ ...theme, title: { ...theme.title, logo: "assets/images/anna_neutral.png" } });
  });
  // Each when it is in view: cards out of sight don't ask.
  const cards = await page.locator(".style-card-thumb").all();
  for (const [index, card] of cards.entries()) {
    await card.scrollIntoViewIfNeeded();
    await expect.poll(() => card.locator("img").getAttribute("src"), { timeout: 15_000 }).not.toBe(before[index]);
  }
});
