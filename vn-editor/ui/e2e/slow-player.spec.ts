import { expect, test, type Page } from "@playwright/test";
import { STILL_REFRESH_MS } from "../src/visual/stillRules";

// #7sqvr5up: what goes wrong when the preview's player is slow, as on a busy
// computer. Each test holds the player back instead of waiting for bad luck.

const PAGE = /mock-player\/index\.html/;

type Win = { __VN_EDITOR_STORE__: { getState: () => any } };
type Watch = { __newAddress: boolean; __lost: number; __vnStillLog: { screen?: string; title?: string }[] };

// An edit of the theme loads the player again. While its page is on the way, the
// player before it is still in the frame and answers. The cards must not take it
// for the new one: what they ask it is lost once the new page comes, and drawn
// again (#nnugr8df). They wait for the new one.
for (const [name, first, second] of [
  ["an edit of the theme", "#123456", null],
  ["the last of two edits of the theme, made before the first one's player came", "#123456", "#654321"],
] as const) test(`a screen's card shows ${name}, when the player loads slowly`, async ({ page }) => {
  await page.setViewportSize({ width: 1800, height: 900 });
  await page.addInitScript(() => {
    if (window !== window.top) return;
    const top = window as unknown as Watch;
    top.__newAddress = false;
    top.__lost = 0;
    // Pictures the old player draws at the new address never arrive.
    window.addEventListener("message", (event) => {
      if (!top.__newAddress || event.data?.type !== "vn-preview-moment-still-result") return;
      event.stopImmediatePropagation();
      top.__lost += 1;
    }, true);
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await expect(page.locator('.v2-screen-thumb[data-still="1"]')).toHaveCount(10);

  // From now on a player's page comes only when the test lets it.
  let arrive = () => {};
  const held = new Promise<void>((resolve) => { arrive = resolve; });
  let coming = 0;
  await page.route(PAGE, async (route) => {
    await page.evaluate(() => { (window as unknown as Watch).__newAddress = true; });
    coming += 1;
    await held;
    // The page of the first edit is not wanted any more after the second.
    await route.continue().catch(() => undefined);
  });
  const paint = (colour: string) => page.evaluate((value) => {
    const store = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    const theme = structuredClone(store.snapshot.theme ?? {});
    theme.title = { ...theme.title, background_color: value };
    store.updateTheme(theme);
  }, colour);
  await paint(first);
  await expect.poll(() => coming).toBe(1);
  // The page is held back for longer than the cards wait after an edit. Their
  // timers were set at the edit, so they have all run out before this one.
  const cardsWaited = () => page.evaluate((ms) => new Promise<void>((resolve) => { window.setTimeout(resolve, ms); }), STILL_REFRESH_MS);
  await cardsWaited();
  const card = page.getByTestId("strip-card-title").locator(".v2-screen-thumb img");
  const old = await card.getAttribute("src");
  if (second) {
    await paint(second);
    await expect.poll(() => coming).toBe(2);
    await cardsWaited();
  }
  // The old player, still in the frame, was asked for nothing.
  expect(await page.evaluate(() => (window as unknown as Watch).__lost)).toBe(0);
  const asked = await page.evaluate(() => {
    (window as unknown as Watch).__newAddress = false;
    return (window as unknown as Watch).__vnStillLog.length;
  });
  arrive();
  await expect.poll(() => card.getAttribute("src")).not.toBe(old);
  // Drawn by the player that came, in the last look and no other.
  const drawn = await page.evaluate((from) => (window as unknown as Watch).__vnStillLog.slice(from).filter((entry) => entry.screen === "title").map((entry) => entry.title), asked);
  expect(drawn).toEqual([second ?? first]);
});

// A page is brought in once it has drawn the look of now, maybe before its last
// picture has come. Its own `load` after that is not another page: what the
// cards have asked it is still answered, and nothing is drawn twice (#2fyyf28c).
test("a screen's card is drawn once when the new page is brought in before it has loaded whole", async ({ page }) => {
  await page.setViewportSize({ width: 1800, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await expect(page.locator('.v2-screen-thumb[data-still="1"]')).toHaveCount(10);

  let finish = () => {};
  const rest = new Promise<void>((resolve) => { finish = resolve; });
  await page.route("**/mock-player/late.png", async (route) => {
    await rest;
    await route.abort().catch(() => undefined);
  });
  await page.route(PAGE, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace("</body>", '<img src="late.png" alt="" hidden></body>') });
  });
  // From here on the log says when the cards ask the new page.
  await page.evaluate(() => {
    const top = window as any;
    const log: unknown[] = top.__vnStillLog;
    top.__drawn = log.length;
    const push = log.push.bind(log);
    log.push = (...entries) => { top.__asked = true; return push(...entries); };
    const store = top.__VN_EDITOR_STORE__.getState();
    const theme = structuredClone(store.snapshot.theme ?? {});
    theme.title = { ...theme.title, background_color: "#123456" };
    store.updateTheme(theme);
  });
  const player = page.locator('iframe[title="player-preview"]');
  await expect.poll(() => page.evaluate(() => (window as any).__asked === true)).toBe(true);
  expect(await player.evaluate((frame: HTMLIFrameElement) => frame.contentDocument!.readyState)).toBe("interactive");
  finish();
  await expect.poll(() => player.evaluate((frame: HTMLIFrameElement) => frame.contentDocument!.readyState)).toBe("complete");

  const drawn = () => page.evaluate(() => (window as any).__vnStillLog.slice((window as any).__drawn).filter((entry: any) => entry.screen).map((entry: any) => entry.screen) as string[]);
  await expect.poll(async () => new Set(await drawn()).size).toBe(10);
  // Asked again, they would be after the cards' wait.
  await page.evaluate((ms) => new Promise<void>((resolve) => { window.setTimeout(resolve, ms); }), STILL_REFRESH_MS);
  await expect.poll(async () => (await drawn()).length).toBe(10);
});

/** The demo's scene cut down to Anna and one line. */
const annaOnly = (page: Page) =>
  page.evaluate(() => {
    const { sceneId, mutateProject } = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    mutateProject((project: any) => {
      const scene = project.scenes[sceneId];
      const steps = [
        ...scene.steps.filter((step: any) => step.type === "background").slice(0, 1),
        { type: "show", id: "enter", character: "anna", expression: "neutral", position: "center" },
        { type: "line", id: "one", speaker: "anna", text: "One" },
      ];
      return { ...project, scenes: { ...project.scenes, [sceneId]: { ...scene, steps } } };
    });
  });

/** A project edited before the first player is ready is loaded into a second
 * one. The first is on the stage; the second comes with the returned call. */
async function secondPlayerHeld(page: Page, edit = annaOnly) {
  let pages = 0;
  let arrive = () => {};
  const held = new Promise<void>((resolve) => { arrive = resolve; });
  let edited = () => {};
  const asked = new Promise<void>((resolve) => { edited = resolve; });
  await page.route(PAGE, async (route) => {
    pages += 1;
    const first = pages === 1;
    // The first player comes once the second one is asked for.
    if (!first) { edited(); await held; } else await asked;
    await route.continue();
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect.poll(() => pages).toBe(1);
  await edit(page);
  await page.getByTestId("moment-0").click();
  await expect.poll(() => pages).toBe(2);
  await expect(page.getByTestId("story-stage")).toHaveAttribute("data-stage-mode", "live", { timeout: 30_000 });
  return () => arrive();
}

// The second player may take the stage in the middle of a drag. It must show the drag.
test("a character being dragged stays under the pointer when another player takes the stage", async ({ page }) => {
  const arrive = await secondPlayerHeld(page);
  const stage = page.getByTestId("story-stage");
  const outline = page.locator('[data-stage-item="game.sprite.anna"]');
  await expect(outline).toBeAttached();
  await expect(stage).toHaveAttribute("data-pictures", "ready");

  const middle = (box: { x: number; width: number } | null) => (box ? box.x + box.width / 2 : Number.NaN);
  const box = (await outline.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height * 0.3;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 50, y - 20);
  await page.mouse.move(x - 97, y - 43);
  const frame = page.getByTestId("preview-frame");
  const before = await frame.getAttribute("src");
  arrive();
  await expect(frame).not.toHaveAttribute("src", before!);
  const sprite = page.frameLocator('[data-testid="preview-frame"]').locator('[data-sprite="anna"]');
  // The pointer has not moved since.
  await expect.poll(async () => Math.abs(middle(await sprite.boundingBox()) - (x - 97))).toBeLessThan(1.5);

  // Released without another move: the project, the frame and the picture agree.
  await page.mouse.up();
  await expect(page.getByTestId("stage-ghost")).toHaveCount(0);
  const area = (await stage.boundingBox())!;
  const placed = await page.evaluate(() => {
    const state = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    return state.snapshot.project.scenes[state.sceneId].steps.find((step: any) => step.id === "enter").position.x as number;
  });
  expect(Math.abs(area.x + placed * area.width - (x - 97))).toBeLessThan(1.5);
  await expect(frame).toHaveAttribute("data-still-settled", "1");
  await expect.poll(async () => Math.abs(middle(await outline.boundingBox()) - (x - 97))).toBeLessThan(1.5);
  await expect.poll(async () => Math.abs(middle(await sprite.boundingBox()) - (x - 97))).toBeLessThan(1.5);
});

/** While `__deaf` is set, the player on show has not said yet what it can do. */
async function makeDeafOnCall(page: Page) {
  await page.addInitScript(() => {
    if (window !== window.top) return;
    window.addEventListener("message", (event) => {
      // Only the player on show is not heard: the coming one must get there.
      const shown = document.querySelector<HTMLIFrameElement>('[data-testid="preview-frame"]')?.contentWindow;
      if ((window as any).__deaf && event.source === shown && event.data?.type === "vn-preview-capabilities") event.stopImmediatePropagation();
    }, true);
  });
}

// Between two players the stage does not know yet what the new one can do. A line
// opened then is typed on the stage once it does, not as text in the panel.
test("a line opened while another player takes the stage is typed on the stage", async ({ page }) => {
  await makeDeafOnCall(page);
  const arrive = await secondPlayerHeld(page);
  const stage = page.getByTestId("story-stage");
  const line = page.locator('[data-stage-item="game.dialogue.text"]');
  await expect(line).toBeAttached();
  await expect(stage).toHaveAttribute("data-line", "one");
  await page.evaluate(() => { (window as any).__deaf = true; });
  arrive();
  await expect(stage).toHaveAttribute("data-stage-mode", "pending");
  // Where the words are is still known: a click beside them is the box's.
  await expect(stage).toHaveAttribute("data-line", "one");
  await line.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.type(" two");
  await page.evaluate(() => { (window as any).__deaf = false; });

  await expect(page.getByTestId("stage-text")).toHaveAttribute("data-ready", "true");
  await expect(page.locator(".stage-text-field")).toHaveText("One two");
  await expect(page.locator(".stage-text-field")).toBeFocused();
  await expect(page.getByTestId("stage-line-text")).toHaveCount(0);
});

// An answer being typed keeps its field when another player takes the stage:
// no letter goes missing in between.
test("an answer goes on being typed while another player takes the stage", async ({ page }) => {
  await makeDeafOnCall(page);
  const arrive = await secondPlayerHeld(page, (target) => target.evaluate(() => {
    const { sceneId, mutateProject } = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    mutateProject((project: any) => {
      const scene = project.scenes[sceneId];
      const steps = [
        ...scene.steps.filter((step: any) => step.type === "background").slice(0, 1),
        { type: "choice", id: "ask", options: [{ label: "Stay", then: "continue" }, { label: "Go", then: "continue" }] },
        { type: "line", id: "after", text: "After." },
      ];
      return { ...project, scenes: { ...project.scenes, [sceneId]: { ...scene, steps } } };
    });
  }));
  const stage = page.getByTestId("story-stage");
  await page.locator('[data-stage-item="game.choice.0"]').focus();
  await page.keyboard.press("Enter");
  const field = page.getByTestId("stage-answer-text").locator(".stage-text-field");
  await expect(field).toBeFocused();
  await expect(page.getByTestId("stage-answer-holding")).toHaveCount(0);
  await page.evaluate(() => { (window as any).__deaf = true; });
  arrive();
  await expect(stage).toHaveAttribute("data-stage-mode", "pending");
  await page.keyboard.type(" here");
  await page.evaluate(() => { (window as any).__deaf = false; });
  await expect(stage).toHaveAttribute("data-stage-mode", "live");
  await page.keyboard.type("!");
  await expect(field).toHaveText("Stay here!");
  await expect(field).toBeFocused();
  await expect.poll(() => page.evaluate(() => {
    const state = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    return state.snapshot.project.scenes[state.sceneId].steps.find((step: any) => step.id === "ask").options[0].label;
  })).toBe("Stay here!");
});

// The press that begins a drag counts between two players as well.
test("a character is dragged and nudged from the moment another player takes the stage", async ({ page }) => {
  await makeDeafOnCall(page);
  const arrive = await secondPlayerHeld(page);
  const stage = page.getByTestId("story-stage");
  await expect(stage).toHaveAttribute("data-pictures", "ready");
  const box = (await page.locator('[data-stage-item="game.sprite.anna"]').boundingBox())!;
  const at = { x: box.x + box.width / 2, y: box.y + box.height * 0.3 };
  const placed = () => page.evaluate(() => {
    const state = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    return state.snapshot.project.scenes[state.sceneId].steps.find((step: any) => step.id === "enter").position.x as number;
  });
  await page.evaluate(() => { (window as any).__deaf = true; });
  arrive();
  await expect(stage).toHaveAttribute("data-stage-mode", "pending");
  await page.keyboard.down("Alt");
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x - 30, at.y);
  await page.mouse.move(at.x - 60, at.y);
  await page.mouse.up();
  await page.keyboard.up("Alt");
  const width = (await stage.boundingBox())!.width;
  await expect.poll(async () => Math.abs((await placed()) - (0.5 - 60 / width))).toBeLessThan(0.002);
  const dragged = await placed();
  await expect(stage).toHaveAttribute("data-stage-mode", "pending");
  await page.keyboard.press("ArrowRight");
  await expect.poll(placed).toBeGreaterThan(dragged);

  // The player that came shows it there.
  await page.evaluate(() => { (window as any).__deaf = false; });
  await expect(stage).toHaveAttribute("data-stage-mode", "live");
  const x = await placed();
  await expect.poll(async () => {
    const sprite = await page.frameLocator('[data-testid="preview-frame"]').locator('[data-sprite="anna"]').boundingBox();
    const area = (await stage.boundingBox())!;
    // Not drawn yet: asked again.
    return sprite ? Math.abs(sprite.x + sprite.width / 2 - area.x - x * area.width) : Number.NaN;
  }).toBeLessThan(1.5);
});
