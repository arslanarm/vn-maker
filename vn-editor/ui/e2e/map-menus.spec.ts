import { expect, test, type Page } from "./test";
import { mapSettled, mapTransform } from "./map";

// #ir83228z: the Map's menus close like any menu, its cards and its view stay
// under the hand, and a scene gets its name right on the card.

type Spot = { x: number; y: number };
type Scene = { title: string; exit: { type: string; scene?: string }; graph_pos: Spot };
type State = { canUndo: boolean; tab: string; sceneId: string | null; snapshot: { project: { meta: { start_scene: string }; scenes: Record<string, Scene> } } };
type Win = { __VN_EDITOR_STORE__: { getState: () => State & { mutateProject: (change: (project: State["snapshot"]["project"]) => unknown) => void } } };

const state = (page: Page) => page.evaluate(() => {
  const { canUndo, tab, sceneId, snapshot } = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
  return { canUndo, tab, sceneId, scenes: snapshot.project.scenes, start: snapshot.project.meta.start_scene };
});
const card = (page: Page, id: string) => page.getByTestId(`scene-node-${id}`);
const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`);
const title = (page: Page, id: string) => card(page, id).locator(".graph-node-title");
const field = (page: Page, id: string) => page.getByTestId(`scene-name-${id}`);
const connectMenu = (page: Page) => page.getByTestId("map-connect-menu");
const cardMenu = (page: Page) => page.getByTestId("map-card-menu");
const places = (page: Page) => page.evaluate(() => Object.fromEntries(
  [...document.querySelectorAll<HTMLElement>(".react-flow__node")].map((item) => [item.dataset.id!, item.style.transform])));
const map = (page: Page) => page.locator(".rail").getByRole("button", { name: "Map", exact: true });
/** Longer than the Map waits for the second press of a double click, and its move. */
const pastTheWait = (page: Page) => page.evaluate(() => new Promise((done) => { setTimeout(done, 900); }));

async function centre(page: Page, id: string): Promise<Spot> {
  const box = (await card(page, id).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
async function dropOn(page: Page, from: string, to: string) {
  await mapSettled(page);
  const [a, b] = [await centre(page, from), await centre(page, to)];
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();
}
/** Talk goes to Hallway already: a drop on Rooftop asks what to do. */
async function askOnDrop(page: Page) {
  await dropOn(page, "hallway", "talk");
  await expect.poll(async () => (await state(page)).scenes.hallway.exit.scene).toBe("talk");
  await dropOn(page, "hallway", "rooftop");
  await expect(connectMenu(page)).toBeVisible();
}
/** A spot of the Map with nothing on it. */
const emptySpot = (page: Page) => page.evaluate(() => {
  const box = document.querySelector(".graph-view")!.getBoundingClientRect();
  for (let y = box.bottom - 60; y > box.top + 60; y -= 20) {
    for (let x = box.left + 100; x < box.right - 330; x += 20) {
      if (document.elementFromPoint(x, y)?.classList.contains("react-flow__pane")) return { x, y };
    }
  }
  throw new Error("no empty spot");
});

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await map(page).click();
  await expect(card(page, "hallway")).toBeVisible();
  await mapSettled(page);
});

const ways: Array<[string, (page: Page) => Promise<void>]> = [
  ["Escape", (page) => page.keyboard.press("Escape")],
  ["Tab", (page) => page.keyboard.press("Tab")],
  ["a click elsewhere", async (page) => { const at = await emptySpot(page); await page.mouse.click(at.x, at.y); }],
  ["a click on another card", (page) => title(page, "talk").click()],
  ["moving the Map", async (page) => {
    const at = await emptySpot(page);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 40, at.y - 30, { steps: 3 });
    await page.mouse.up();
  }],
  ["the wheel", async (page) => { const at = await emptySpot(page); await page.mouse.move(at.x, at.y); await page.mouse.wheel(0, 240); }],
  ["+", (page) => page.getByRole("button", { name: "Zoom in" }).click()],
  ["Show all", (page) => page.getByRole("button", { name: "Show all" }).click()],
  ["leaving the Map", (page) => page.locator(".rail").getByRole("button", { name: "Library", exact: true }).click()],
];
for (const [name, close] of ways) {
  test(`the menus close by ${name}, and the story stays as it was`, async ({ page }) => {
    await askOnDrop(page);
    const before = (await state(page)).scenes;
    await close(page);
    await expect(connectMenu(page)).toHaveCount(0);
    expect((await state(page)).scenes).toEqual(before);

    if (name === "leaving the Map") await map(page).click();
    await mapSettled(page);
    await card(page, "hallway").click({ button: "right" });
    await expect(cardMenu(page)).toBeVisible();
    await close(page);
    await expect(cardMenu(page)).toHaveCount(0);
    expect((await state(page)).scenes).toEqual(before);
  });
}

test("a menu left open stays, also past the wait for a second press", async ({ page }) => {
  await card(page, "talk").click({ button: "right" });
  await pastTheWait(page);
  await expect(cardMenu(page)).toBeVisible();
  await expect(cardMenu(page).getByRole("menuitem")).toHaveText(["Open", "Rename", "Make it the start", "Delete"]);
});

test("a menu opened while the Map still moves by itself stays, and the Map stops under it", async ({ page }) => {
  // One frame apart: "Show all" moves for 200 ms, also to where the Map already is.
  const open = (zoomFirst: boolean) => page.evaluate(async (zoom) => {
    const frame = () => new Promise((done) => { requestAnimationFrame(done); });
    const press = (selector: string) => document.querySelector<HTMLElement>(selector)!.click();
    if (zoom) press(".graph-controls button");
    await frame();
    [...document.querySelectorAll<HTMLElement>(".map-toolbar button")].find((item) => item.textContent === "Show all")!.click();
    await frame();
    await frame();
    const card = document.querySelector('[data-testid="scene-node-hallway"]')!;
    const box = card.getBoundingClientRect();
    card.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: box.x + 20, clientY: box.y + 20 }));
    return getComputedStyle(document.querySelector(".react-flow__viewport")!).transform;
  }, zoomFirst);
  for (const zoomFirst of [false, true]) {
    const stopped = await open(zoomFirst);
    await pastTheWait(page);
    await expect(cardMenu(page)).toBeVisible();
    expect(await mapTransform(page)).toBe(stopped);
    await page.keyboard.press("Escape");
    await expect(cardMenu(page)).toHaveCount(0);
  }
});

test("clicks on cards and on empty space never move a Map that shows them", async ({ page }) => {
  // Small enough for every card to be clear of the panel.
  await page.getByRole("button", { name: "Show all" }).click();
  await pastTheWait(page);
  const before = await mapTransform(page);
  for (const id of ["talk", "hallway", "rooftop"]) {
    await card(page, id).click();
    await expect(page.getByTestId("map-scene-card")).toBeVisible();
    await pastTheWait(page);
    expect(await mapTransform(page)).toBe(before);
    const at = await emptySpot(page);
    await page.mouse.click(at.x, at.y);
    await expect(page.getByTestId("map-scene-card")).toHaveCount(0);
    await pastTheWait(page);
    expect(await mapTransform(page)).toBe(before);
    // The same card again: its panel is back.
    await card(page, id).click();
    await expect(page.getByTestId("map-scene-card")).toBeVisible();
  }
  expect((await state(page)).canUndo).toBe(false);
});

test("a card the panel would cover opens by a double click, and a single one brings it into view", async ({ page }) => {
  const under = async () => {
    const empty = await emptySpot(page);
    await page.mouse.click(empty.x, empty.y);
    await expect(page.getByTestId("map-scene-card")).toHaveCount(0);
    const [box, view] = [(await card(page, "hallway").boundingBox())!, (await page.locator(".graph-view").boundingBox())!];
    const by = view.x + view.width - 20 - (box.x + box.width);
    await page.mouse.move(empty.x, empty.y);
    await page.mouse.down();
    await page.mouse.move(empty.x + by, empty.y, { steps: 4 });
    await page.mouse.up();
    // The press on empty space hides the panel; the card is at the right edge.
    await mapSettled(page);
  };
  await under();
  const scale = (await mapTransform(page)).split(",")[0];
  await card(page, "hallway").click();
  await expect(page.getByTestId("map-scene-card")).toBeVisible();
  await expect.poll(async () => {
    const [box, panel] = [await card(page, "hallway").boundingBox(), await page.getByTestId("map-scene-card").boundingBox()];
    return box!.x + box!.width <= panel!.x || box!.y >= panel!.y + panel!.height;
  }).toBe(true);
  expect((await mapTransform(page)).split(",")[0]).toBe(scale);

  await under();
  const at = await centre(page, "hallway");
  await page.mouse.click(at.x, at.y, { clickCount: 2, delay: 40 });
  await expect.poll(async () => (await state(page)).tab).toBe("scenes");
  expect((await state(page)).sceneId).toBe("hallway");
});

test("cards nobody has placed stay where they are after a connection, and Undo keeps them there", async ({ page }) => {
  await page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().mutateProject((project) => ({
    ...project,
    scenes: Object.fromEntries(Object.entries(project.scenes).map(([id, scene]) => [id, { ...scene, graph_pos: { x: 0, y: 0 } }])),
  })));
  await mapSettled(page);
  await page.getByRole("button", { name: "Show all" }).click();
  await pastTheWait(page);
  const [before, view] = [await places(page), await mapTransform(page)];
  await dropOn(page, "hallway", "rooftop");
  await expect.poll(async () => (await state(page)).scenes.hallway.exit).toEqual({ type: "goto", scene: "rooftop" });
  await pastTheWait(page);
  expect(await places(page)).toEqual(before);
  expect(await mapTransform(page)).toBe(view);
  // Also when the Map is opened again.
  await page.locator(".rail").getByRole("button", { name: "Library", exact: true }).click();
  await map(page).click();
  await mapSettled(page);
  expect(await places(page)).toEqual(before);
  // One step takes the arrow back, and the cards do not notice.
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await state(page)).scenes.hallway.exit.type).toBe("end");
  expect(await places(page)).toEqual(before);
});

test("a double click on the name renames, elsewhere it opens; Enter and a click elsewhere save, Escape does not", async ({ page }) => {
  const id = "talk";
  const was = (await state(page)).scenes[id].title;
  const height = (await card(page, id).boundingBox())!.height;
  await title(page, id).dblclick();
  await expect(field(page, id)).toBeFocused();
  expect(Math.abs((await card(page, id).boundingBox())!.height - height)).toBeLessThan(1.5);
  expect(await field(page, id).evaluate((input: HTMLInputElement) => input.value.slice(input.selectionStart!, input.selectionEnd!))).toBe(was);
  await page.keyboard.type("Nobody");
  await page.keyboard.press("Escape");
  await expect(title(page, id)).toHaveText(was);
  expect(await state(page)).toMatchObject({ canUndo: false, tab: "map" });

  // The card has the focus again: F2 opens the same field.
  await expect(node(page, id)).toBeFocused();
  await page.keyboard.press("F2");
  await page.keyboard.type("A long talk");
  await page.keyboard.press("Enter");
  await expect(title(page, id)).toHaveText("A long talk");
  // Its id is as it was, and the whole name is one step of Undo.
  expect((await state(page)).scenes[id].title).toBe("A long talk");
  await page.keyboard.press("Control+z");
  await expect(title(page, id)).toHaveText(was);
  expect((await state(page)).canUndo).toBe(false);

  await title(page, id).dblclick();
  await field(page, id).fill("By a click");
  const at = await emptySpot(page);
  await page.mouse.click(at.x, at.y);
  await expect(title(page, id)).toHaveText("By a click");

  // A wiped name is no name.
  await title(page, id).dblclick();
  await field(page, id).fill("  ");
  await page.keyboard.press("Enter");
  await expect(title(page, id)).toHaveText("By a click");

  await card(page, id).locator(".graph-node-picture").dblclick();
  await expect.poll(async () => (await state(page)).tab).toBe("scenes");
});

test("the card's menu works from the keyboard and does what the Scene screen does", async ({ page }) => {
  await node(page, "talk").focus();
  await page.keyboard.press("Shift+F10");
  const item = (name: string) => cardMenu(page).getByRole("menuitem", { name });
  await expect(item("Open")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(item("Delete")).toBeFocused();
  const colour = (name: string) => item(name).evaluate((button) => getComputedStyle(button).color);
  expect(await colour("Delete")).not.toBe(await colour("Open"));
  await page.keyboard.press("Escape");
  await expect(cardMenu(page)).toHaveCount(0);
  await expect(node(page, "talk")).toBeFocused();

  // Delete asks as there, for Rooftop leads here; Cancel leaves the scene.
  await page.keyboard.press("Shift+F10");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  const question = page.getByRole("alertdialog").or(page.getByRole("dialog"));
  await expect(question).toContainText("Talking with Anna");
  await question.getByRole("button", { name: "Cancel" }).click();
  expect((await state(page)).scenes.talk).toBeTruthy();

  await card(page, "talk").click({ button: "right" });
  await item("Make it the start").click();
  await expect.poll(async () => (await state(page)).start).toBe("talk");
  await card(page, "talk").click({ button: "right" });
  await expect(item("Make it the start")).toBeDisabled();
  await expect(item("Make it the start")).toHaveAttribute("title", "This is already the start scene.");
  await expect(item("Delete")).toBeDisabled();
  await expect(item("Delete")).toHaveAttribute("title", "Make another scene the start scene first.");
  await item("Rename").click();
  await expect(field(page, "talk")).toBeFocused();
  await page.keyboard.press("Escape");

  await card(page, "hallway").click({ button: "right" });
  await item("Delete").click();
  await question.getByRole("button", { name: "Delete scene" }).click();
  // Talk still leads there: a card says that the scene is missing.
  await expect(title(page, "hallway")).toHaveText("Missing scene");
  expect((await state(page)).scenes.hallway).toBeUndefined();
  await card(page, "hallway").click({ button: "right" });
  await expect(cardMenu(page)).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(title(page, "hallway")).not.toHaveText("Missing scene");

  await card(page, "hallway").click({ button: "right" });
  await item("Open").click();
  await expect.poll(async () => (await state(page)).tab).toBe("scenes");
  expect((await state(page)).sceneId).toBe("hallway");
});

test("new scenes are numbered, get a free place in view and their name at once", async ({ page }) => {
  await page.getByRole("button", { name: "Show all" }).click();
  await pastTheWait(page);
  const [before, view] = [await places(page), await mapTransform(page)];
  const add = () => page.getByTestId("map-toolbar").getByRole("button", { name: "New scene", exact: true }).click();
  await add();
  await expect(field(page, "scene_1")).toBeFocused();
  await expect(field(page, "scene_1")).toHaveValue("New scene");
  await page.keyboard.press("Escape");
  // Nothing leads to it yet: the card says so as the list of scenes does.
  await expect(card(page, "scene_1").locator(".scene-problems")).toHaveText(/^⚠ \d+$/);
  await add();
  await expect(field(page, "scene_2")).toHaveValue("New scene 2");
  await expect(field(page, "scene_2")).toBeFocused();
  await page.keyboard.type("The attic");
  await page.keyboard.press("Enter");
  await expect(title(page, "scene_2")).toHaveText("The attic");
  // "New scene 2" is free again.
  await add();
  await expect(field(page, "scene_3")).toHaveValue("New scene 2");
  await page.keyboard.press("Escape");

  await pastTheWait(page);
  expect(await mapTransform(page)).toBe(view);
  expect(await places(page)).toMatchObject(before);
  const boxes = await Promise.all(["rooftop", "talk", "hallway", "scene_1", "scene_2", "scene_3"].map(async (id) => (await card(page, id).boundingBox())!));
  boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) =>
    expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true)));
});

test("a new scene on the Scenes screen opens its name for typing; Escape leaves the numbered one", async ({ page }) => {
  await page.locator(".rail").getByRole("button", { name: "Scenes", exact: true }).click();
  const name = page.getByLabel("Scene title");
  await page.getByRole("button", { name: "+ Scene" }).click();
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("New scene");
  await page.keyboard.type("Cellar");
  await page.keyboard.press("Enter");
  await expect(name).not.toBeFocused();
  expect((await state(page)).scenes.scene_1.title).toBe("Cellar");
  await page.getByRole("button", { name: "+ Scene" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "+ Scene" }).click();
  await expect(name).toHaveValue("New scene 2");
  await expect(name).toBeFocused();
  await page.keyboard.type("Nobody");
  await page.keyboard.press("Escape");
  await expect(name).toHaveValue("New scene 2");
});

test("Backspace leaves the selected card on the Map", async ({ page }) => {
  await card(page, "talk").click();
  await node(page, "talk").focus();
  await page.keyboard.press("Backspace");
  await pastTheWait(page);
  await expect(card(page, "talk")).toBeVisible();
});
