// #838ernaz: an edit of the theme reaches the Screens preview twice. The loaded
// player takes it in place, and about 0.3 s later a new page is loaded. A drag
// must neither be lost to the new page nor start from a frame of the old theme.
// Every order here is forced: pages and answers come when the test lets them.
import { expect, test, type Page } from "@playwright/test";

type Win = { __VN_EDITOR_STORE__: { getState: () => any } };
const PAGE = /mock-player\/index\.html\?.*\bscreen=title\b/;
const TEXT = {
  en: { open: "Open demo project", screens: "Screens", updating: "Updating preview…" },
  ru: { open: "Открыть демо-проект", screens: "Экраны", updating: "Превью обновляется…" },
} as const;
const frame = (page: Page) => page.locator('iframe[title="player-preview"]');
const overlay = (page: Page) => page.getByTestId("visual-overlay");
const outline = (page: Page) => page.getByTestId("visual-outline-selected");
const handle = (page: Page) => page.getByTestId("visual-drag-move");
const ready = (page: Page) => expect(overlay(page)).toHaveAttribute("data-visual-player", "ready");
const place = (page: Page) =>
  page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().snapshot.theme.title?.title_positioning ?? null);

/** Every page after the first waits for `arrive()`. */
async function holdPages(page: Page) {
  let held = false;
  let arrive = () => {};
  const gate = new Promise<void>((resolve) => { arrive = resolve; });
  await page.route(PAGE, async (route) => {
    if (held) await gate;
    await route.continue().catch(() => undefined);
  });
  return { hold: () => { held = true; }, arrive };
}

async function openTitle(page: Page, lang: "en" | "ru" = "en") {
  await page.addInitScript((value) => localStorage.setItem("vn-editor-locale", value), lang);
  await page.goto("/");
  await page.getByRole("button", { name: TEXT[lang].open }).click();
  await page.getByRole("button", { name: TEXT[lang].screens, exact: true }).click();
  await expect(overlay(page)).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
  await page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().setVisualSelectedId("title.title"));
  await expect(handle(page)).toBeVisible();
}

/** Takes the title by its middle, without snapping. */
async function take(page: Page) {
  const box = (await handle(page).boundingBox())!;
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.keyboard.down("Alt");
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  return at;
}
async function drop(page: Page) {
  await page.mouse.up();
  await page.keyboard.up("Alt");
}
/** Whole pixels of the 1280 wide game for a way on the screen. */
async function inGame(page: Page, way: number) {
  return (way * 1280) / (await frame(page).boundingBox())!.width;
}

test("a drag held while the new page comes in goes on and writes the whole way", async ({ page }) => {
  const pages = await holdPages(page);
  await openTitle(page);
  pages.hold();
  let at = await take(page);
  await page.mouse.move(at.x + 20, at.y + 10, { steps: 3 });
  await drop(page);
  await ready(page);
  const first = await place(page);
  const src = (await frame(page).getAttribute("src"))!;

  at = await take(page);
  await page.mouse.move(at.x + 15, at.y + 5, { steps: 3 });
  const dragged = await handle(page).boundingBox();
  // What the artist would see while the page is exchanged.
  await page.evaluate(() => {
    const seen = ((window as any).__seen = { handle: true, player: [] as string[] });
    const root = document.querySelector<HTMLElement>('[data-testid="visual-overlay"]')!;
    new MutationObserver(() => {
      if (!root.querySelector('[data-testid="visual-drag-move"]')) seen.handle = false;
      if (root.dataset.visualPlayer !== "ready") seen.player.push(root.dataset.visualPlayer!);
    }).observe(root, { attributes: true, childList: true, subtree: true });
  });
  pages.arrive();
  await expect(frame(page)).not.toHaveAttribute("src", src);
  await expect(page.locator('iframe[title="player-preview-next"]')).toHaveCount(0);
  expect(await handle(page).boundingBox()).toEqual(dragged);
  await page.mouse.move(at.x + 30, at.y + 15, { steps: 3 });
  // The handle was there all along, and the stage did not pause for the page.
  expect(await page.evaluate(() => (window as any).__seen)).toEqual({ handle: true, player: [] });
  await drop(page);

  const second = await place(page);
  expect(second.anchor).toBe(first.anchor);
  expect(Math.abs(second.offset.x - first.offset.x - (await inGame(page, 30)))).toBeLessThanOrEqual(1);
  expect(Math.abs(second.offset.y - first.offset.y - (await inGame(page, 15)))).toBeLessThanOrEqual(1);
});

test("the new page is not seen before it has drawn the edit", async ({ page }) => {
  const pages = await holdPages(page);
  await openTitle(page);
  pages.hold();
  const src = (await frame(page).getAttribute("src"))!;
  const at = await take(page);
  await page.mouse.move(at.x + 20, at.y + 10, { steps: 3 });
  await drop(page);
  const next = page.locator('iframe[title="player-preview-next"]');
  await expect(next).toHaveCount(1);
  await expect(next).toHaveCSS("opacity", "0");
  await expect(frame(page)).toHaveAttribute("src", src);
  // The page brought in is the one that was loaded, not loaded once more.
  await next.evaluate((node) => { (node as any).__marker = "loaded here"; });
  let requests = 0;
  page.on("request", (request) => { if (PAGE.test(request.url())) requests += 1; });
  pages.arrive();
  await expect(frame(page)).not.toHaveAttribute("src", src);
  expect(await frame(page).evaluate((node) => (node as any).__marker)).toBe("loaded here");
  await expect(frame(page)).toHaveAttribute("data-preview-swaps", "1");
  await ready(page);
  expect(requests).toBe(0);
});

test("a second drag right after the first starts from the new place", async ({ page }) => {
  const pages = await holdPages(page);
  await openTitle(page);
  pages.hold();
  let at = await take(page);
  await page.mouse.move(at.x + 40, at.y + 10, { steps: 3 });
  await drop(page);
  const first = await place(page);
  await ready(page);
  at = await take(page);
  await page.mouse.move(at.x + 10, at.y + 20, { steps: 3 });
  await drop(page);
  const second = await place(page);
  expect(Math.abs(second.offset.x - first.offset.x - (await inGame(page, 10)))).toBeLessThanOrEqual(1);
  expect(Math.abs(second.offset.y - first.offset.y - (await inGame(page, 20)))).toBeLessThanOrEqual(1);
  pages.arrive();
});

/** The player takes a look only when `__letSwap()` is called in the editor. */
async function holdSwaps(page: Page) {
  await page.evaluate(() => {
    const real = (window as any).__vnMockValidateSwap;
    let open = () => {};
    const gate = new Promise<void>((resolve) => { open = resolve; });
    (window as any).__letSwap = open;
    (window as any).__vnMockValidateSwap = async (...parts: unknown[]) => { await gate; return real(...parts); };
  });
}

for (const lang of ["en", "ru"] as const) {
  test(`${lang}: until the player has the edit, nothing on the stage reacts and a long wait is explained`, async ({ page }) => {
    const pages = await holdPages(page);
    await openTitle(page, lang);
    pages.hold();
    await holdSwaps(page);
    const old = (await outline(page).boundingBox())!;
    let at = await take(page);
    await page.mouse.move(at.x + 60, at.y + 30, { steps: 3 });
    await drop(page);
    const first = await place(page);

    // The frame stays at the old place, dimmed, with nothing to take hold of.
    await expect(overlay(page)).toHaveAttribute("data-visual-player", "waiting");
    await expect(overlay(page)).toHaveCSS("cursor", "progress");
    await expect(handle(page)).toHaveCount(0);
    await expect(outline(page)).toHaveCSS("opacity", "0.4");
    const dimmed = (await outline(page).boundingBox())!;
    expect(Math.abs(dimmed.x - old.x)).toBeLessThan(1);
    await expect(page.getByTestId("visual-updating")).toHaveText(TEXT[lang].updating);

    // A click selects nothing else, and hovering shows nothing.
    const stage = (await overlay(page).boundingBox())!;
    await page.mouse.click(stage.x + 20, stage.y + stage.height - 20);
    await expect(page.getByTestId("visual-outline-hover")).toHaveCount(0);
    // A press held until the pause is over starts nothing either.
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.evaluate(() => (window as any).__letSwap());
    await ready(page);
    await expect(page.getByTestId("visual-updating")).toHaveCount(0);
    await expect(outline(page)).toHaveCSS("opacity", "1");
    await page.mouse.move(at.x + 50, at.y + 50, { steps: 3 });
    await page.mouse.up();
    expect(await place(page)).toEqual(first);
    expect(await page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().visualSelectedId)).toBe("title.title");

    // The frame is where the title is now; the next press takes it.
    const fresh = (await outline(page).boundingBox())!;
    expect(Math.abs(fresh.x - old.x - 60)).toBeLessThan(2);
    at = await take(page);
    await page.mouse.move(at.x + 10, at.y, { steps: 3 });
    await drop(page);
    expect((await place(page)).offset.x).toBeGreaterThan(first.offset.x);
    pages.arrive();
  });
}

test("Escape clears the selection during the wait", async ({ page }) => {
  const pages = await holdPages(page);
  await openTitle(page);
  pages.hold();
  await holdSwaps(page);
  const at = await take(page);
  await page.mouse.move(at.x + 20, at.y + 10, { steps: 3 });
  await drop(page);
  await expect(overlay(page)).toHaveAttribute("data-visual-player", "waiting");
  await overlay(page).focus();
  await page.keyboard.press("Escape");
  await expect(outline(page)).toHaveCount(0);
});

test("an edit the player cannot take in place waits for the new page", async ({ page }) => {
  const pages = await holdPages(page);
  await openTitle(page);
  pages.hold();
  const src = (await frame(page).getAttribute("src"))!;
  await page.evaluate(() =>
    (window as unknown as Win).__VN_EDITOR_STORE__.getState().mutateProject((project: any) => ({ ...project, meta: { ...project.meta, title: "Another name" } })));
  await expect(overlay(page)).toHaveAttribute("data-visual-player", "waiting");
  await expect(handle(page)).toHaveCount(0);
  await expect(page.locator('iframe[title="player-preview-next"]')).toHaveCount(1);
  await expect(overlay(page)).toHaveAttribute("data-visual-player", "waiting");
  pages.arrive();
  await expect(frame(page)).not.toHaveAttribute("src", src);
  await ready(page);
  await expect(handle(page)).toBeVisible();
});

test("a drag gives up when the element turns out to be somewhere else", async ({ page }) => {
  const pages = await holdPages(page);
  await openTitle(page);
  pages.hold();
  const at = await take(page);
  await page.mouse.move(at.x + 20, at.y + 10, { steps: 3 });
  const moved = { anchor: "top_center", offset: { x: -200, y: 60 } };
  await page.evaluate((value) => {
    const store = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    store.updateTheme({ ...store.snapshot.theme, title: { ...store.snapshot.theme.title, title_positioning: value } });
  }, moved);
  await ready(page);
  await page.mouse.move(at.x + 40, at.y + 20, { steps: 3 });
  await drop(page);
  expect(await place(page)).toEqual(moved);
  pages.arrive();
});

test("arrow keys pressed in a row all count and are one undo step", async ({ page }) => {
  await openTitle(page);
  const at = await take(page);
  await page.mouse.move(at.x + 20, at.y + 10, { steps: 3 });
  await drop(page);
  await ready(page);
  const first = await place(page);
  await overlay(page).focus();
  // Held down: repeats without a key up, far faster than a page loads.
  for (let i = 0; i < 12; i += 1) await page.keyboard.down("ArrowRight");
  await page.keyboard.up("ArrowRight");
  expect((await place(page)).offset.x).toBe(first.offset.x + 12);
  await page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().undo());
  expect(await place(page)).toEqual(first);
});

test("a page that fails after another screen was chosen does not come in", async ({ page }) => {
  const pages = await holdPages(page);
  await openTitle(page);
  pages.hold();
  const at = await take(page);
  await page.mouse.move(at.x + 20, at.y + 10, { steps: 3 });
  await drop(page);
  const next = page.locator('iframe[title="player-preview-next"]');
  await expect(next).toHaveCount(1);
  await page.getByTestId("strip-card-save").click();
  // The title's page says it cannot start, in the same turn as the click is felt.
  await next.evaluate((node: HTMLIFrameElement) =>
    window.dispatchEvent(new MessageEvent("message", { source: node.contentWindow, data: { type: "vn-preview-error", message: "late" } }))).catch(() => undefined);
  await expect(frame(page)).toHaveAttribute("src", /screen=save/);
  await expect(overlay(page)).toHaveAttribute("data-visual-supported", "1");
  await expect(next).toHaveCount(0);
  pages.arrive();
});
