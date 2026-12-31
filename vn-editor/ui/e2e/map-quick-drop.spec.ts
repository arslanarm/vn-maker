import { expect, test, type Page } from "@playwright/test";
import { mapSettled } from "./map";

// A quick drag reaches the page as one or two long mouse moves. The card has to stay under the
// pointer all the same: it used to be held where the first move ended, so it stayed behind and a
// drop on another scene moved the card instead of asking for a connection.

type Spot = { x: number; y: number };
type Scene = { exit: { type: string; scene?: string }; graph_pos: Spot };
type State = { canUndo: boolean; dirty: boolean; tab: string; sceneId: string | null; snapshot: { project: { scenes: Record<string, Scene> } } };

const state = (page: Page) =>
  page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => State } }).__VN_EDITOR_STORE__;
    const { canUndo, dirty, tab, sceneId, snapshot } = store.getState();
    return { canUndo, dirty, tab, sceneId, scenes: snapshot.project.scenes };
  });
const sceneOf = async (page: Page, id: string) => (await state(page)).scenes[id];
const card = (page: Page, id: string) => page.getByTestId(`scene-node-${id}`);

async function centre(page: Page, id: string): Promise<Spot> {
  const box = (await card(page, id).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function drag(page: Page, from: Spot, to: Spot, steps: number) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps });
  await page.mouse.up();
}

async function dropOn(page: Page, from: string, to: string, steps: number) {
  await mapSettled(page);
  await drag(page, await centre(page, from), await centre(page, to), steps);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.locator(".rail").getByRole("button", { name: "Map", exact: true }).click();
  await expect(card(page, "hallway")).toBeVisible();
  await mapSettled(page);
});

for (const steps of [1, 2, 4]) {
  test(`a scene dropped on another in ${steps} mouse move(s) is connected and never moved`, async ({ page }) => {
    const place = (await sceneOf(page, "hallway")).graph_pos;
    const onScreen = await centre(page, "hallway");

    await dropOn(page, "hallway", "talk", steps);
    await expect.poll(async () => (await sceneOf(page, "hallway")).exit).toEqual({ type: "goto", scene: "talk" });

    await dropOn(page, "hallway", "rooftop", steps);
    const menu = page.getByTestId("map-connect-menu");
    await expect(menu.getByRole("menuitem").first()).toHaveText("Go here instead of “Talking with Anna”");
    await menu.getByRole("menuitem").first().click();
    await expect.poll(async () => (await sceneOf(page, "hallway")).exit).toEqual({ type: "goto", scene: "rooftop" });

    expect((await sceneOf(page, "hallway")).graph_pos).toEqual(place);
    await mapSettled(page);
    const back = await centre(page, "hallway");
    expect(Math.hypot(back.x - onScreen.x, back.y - onScreen.y)).toBeLessThan(1);

    // One Undo per connection.
    await page.keyboard.press("Control+z");
    await expect.poll(async () => (await sceneOf(page, "hallway")).exit).toEqual({ type: "goto", scene: "talk" });
    await page.keyboard.press("Control+z");
    await expect.poll(async () => (await sceneOf(page, "hallway")).exit).toEqual({ type: "end" });
    expect((await state(page)).canUndo).toBe(false);
  });
}

test("a scene dropped on empty space in one move lands under the pointer, and Undo returns it", async ({ page }) => {
  const before = (await sceneOf(page, "hallway")).graph_pos;
  const from = await centre(page, "hallway");
  await drag(page, from, { x: from.x - 60, y: from.y + 170 }, 1);
  await expect.poll(async () => (await sceneOf(page, "hallway")).graph_pos).not.toEqual(before);
  await mapSettled(page);
  const at = await centre(page, "hallway");
  expect(Math.abs(at.x - (from.x - 60))).toBeLessThan(1.5);
  expect(Math.abs(at.y - (from.y + 170))).toBeLessThan(1.5);
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await sceneOf(page, "hallway")).graph_pos).toEqual(before);
  expect((await state(page)).canUndo).toBe(false);
});

test("a refused quick drop returns the card and saves nothing", async ({ page }) => {
  const from = await centre(page, "talk");
  // Talking with Anna already goes to Hallway.
  await dropOn(page, "talk", "hallway", 1);
  await expect(page.getByTestId("map-connect-notice")).toContainText("Already connected");
  await mapSettled(page);
  const back = await centre(page, "talk");
  expect(Math.hypot(back.x - from.x, back.y - from.y)).toBeLessThan(1);
  expect(await state(page)).toMatchObject({ canUndo: false, dirty: false });
});

test("a click selects a card and a double click opens it; neither saves a place", async ({ page }) => {
  await card(page, "hallway").click();
  await expect.poll(async () => (await state(page)).sceneId).toBe("hallway");
  expect(await state(page)).toMatchObject({ canUndo: false, dirty: false, tab: "map" });

  // A hand that shakes by a pixel has not moved the card either.
  const at = await centre(page, "talk");
  await drag(page, at, { x: at.x + 1, y: at.y }, 1);
  await mapSettled(page);
  expect(await centre(page, "talk")).toEqual(at);
  expect(await state(page)).toMatchObject({ canUndo: false, dirty: false });

  await card(page, "talk").dblclick();
  await expect.poll(async () => (await state(page)).tab).toBe("scenes");
  expect(await state(page)).toMatchObject({ sceneId: "talk", canUndo: false, dirty: false });
});
