import { expect, test } from "@playwright/test";

// #5viqyvy3: trying a style on by hovering its card swaps it into the player
// already on the stage. The player is not loaded again, and the stills it is
// drawing for the cards keep coming.

const wide = { width: 1800, height: 900 };

test("moving across the style cards swaps each style in, loads no new player, and every card still arrives", async ({ page }) => {
  let loads = 0;
  page.on("request", (request) => {
    if (/\/mock-player\/index\.html/.test(request.url()) && request.resourceType() === "document") loads += 1;
  });
  await page.setViewportSize(wide);
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  const frame = page.locator('iframe[title="player-preview"]');
  await expect(frame).toHaveAttribute("data-preview-ready", "1");
  await page.getByRole("button", { name: "Styles", exact: true }).click();
  const cards = page.locator(".style-card");
  await expect(cards).toHaveCount(6);
  await expect(frame).toHaveAttribute("data-preview-ready", "1");
  const src = await frame.getAttribute("src");
  const loadsBefore = loads;

  // Across all six cards while their stills are still on the way.
  for (const card of await cards.all()) {
    const before = Number(await frame.getAttribute("data-preview-swaps"));
    await card.hover();
    await expect.poll(async () => Number(await frame.getAttribute("data-preview-swaps"))).toBeGreaterThan(before);
  }
  // Leaving the cards brings the project's own theme back the same way.
  const beforeLeave = Number(await frame.getAttribute("data-preview-swaps"));
  await page.mouse.move(1, 1);
  await expect.poll(async () => Number(await frame.getAttribute("data-preview-swaps"))).toBeGreaterThan(beforeLeave);

  for (const thumb of await page.locator(".style-card-thumb").all()) {
    await thumb.scrollIntoViewIfNeeded();
    await expect(thumb).toHaveAttribute("data-still", "1");
  }
  expect(await frame.getAttribute("src")).toBe(src);
  expect(loads - loadsBefore).toBe(0);
});
