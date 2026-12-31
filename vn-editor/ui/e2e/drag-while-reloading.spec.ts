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

/** On a slow machine the handle of the last drag may just be giving way to the next one. */
async function handleBox(page: Page) {
  let box!: { x: number; y: number; width: number; height: number };
  await expect(async () => { box = (await handle(page).boundingBox())!; expect(box).not.toBeNull(); }).toPass();
  return box;
}

/** Takes the title by its middle, without snapping. */
async function take(page: Page) {
  const box = await handleBox(page);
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
    await expect(outline(page)).toHaveCSS("opacity", "0.7");
    await expect(outline(page)).toHaveCSS("border-top-style", "dashed");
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
    await expect(outline(page)).toHaveCSS("border-top-style", "solid");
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
  await page.evaluate(async () => {
    const seen = ((window as any).__shown = [] as string[]);
    new MutationObserver(() => {
      const front = document.querySelector('iframe[title="player-preview"]')?.getAttribute("src") ?? "";
      if (seen[seen.length - 1] !== front) seen.push(front);
    }).observe(document.body, { attributes: true, childList: true, subtree: true });
    const incoming = document.querySelector<HTMLIFrameElement>('iframe[title="player-preview-next"]')!;
    (window as any).__late = incoming.getAttribute("src");
    const source = incoming.contentWindow;
    document.querySelector<HTMLElement>('[data-testid="strip-card-save"]')!.click();
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
    // The page of Save is still 0.3 s away; the title's one says it cannot start.
    window.dispatchEvent(new MessageEvent("message", { source, data: { type: "vn-preview-error", message: "late" } }));
  });
  await expect(frame(page)).toHaveAttribute("src", /screen=save/);
  await expect(overlay(page)).toHaveAttribute("data-visual-supported", "1");
  await expect(next).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__shown.includes((window as any).__late))).toBe(false);
  pages.arrive();
});

const setTheme = (page: Page, title: Record<string, unknown>) =>
  page.evaluate((change) => {
    const store = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    store.updateTheme({ ...store.snapshot.theme, title: { ...store.snapshot.theme.title, ...change } });
  }, title);
const next = (page: Page) => page.locator('iframe[title="player-preview-next"]');

test("of edits in a row only the page of the last one comes in, and never more than two are open", async ({ page }) => {
  const held: { url: string; go: () => void }[] = [];
  let hold = false;
  await page.route(PAGE, async (route) => {
    if (hold) await new Promise<void>((go) => { held.push({ url: route.request().url().replace(/^https?:\/\/[^/]+/, ""), go }); });
    await route.continue().catch(() => undefined);
  });
  await openTitle(page);
  hold = true;
  await page.evaluate(() => {
    const seen = ((window as any).__pages = { most: 0, shown: [] as string[] });
    new MutationObserver(() => {
      const frames = [...document.querySelectorAll<HTMLIFrameElement>('iframe[title^="player-preview"]')];
      seen.most = Math.max(seen.most, frames.length);
      const front = frames.find((node) => node.title === "player-preview")!.getAttribute("src")!;
      if (seen.shown[seen.shown.length - 1] !== front) seen.shown.push(front);
    }).observe(document.body, { attributes: true, childList: true, subtree: true });
  });
  const place = (x: number) => ({ title_positioning: { anchor: "top_center", offset: { x, y: 60 } } });
  await setTheme(page, place(-100));
  await expect.poll(() => held.length).toBe(1);
  await setTheme(page, place(100));
  await expect.poll(() => held.length).toBe(2);
  // The page given up comes first.
  held[0].go();
  await expect(next(page)).toHaveAttribute("src", held[1].url);
  held[1].go();
  await expect(frame(page)).toHaveAttribute("src", held[1].url);
  await ready(page);
  const text = page.frameLocator('iframe[title="player-preview"]').locator('[data-mock-text="title.title"]');
  const [drawn, framed] = [(await text.boundingBox())!, (await outline(page).boundingBox())!];
  expect(Math.abs(drawn.x + drawn.width / 2 - framed.x - framed.width / 2)).toBeLessThan(2);
  const stage = (await frame(page).boundingBox())!;
  expect(framed.x + framed.width / 2).toBeGreaterThan(stage.x + stage.width / 2 + 50);
  const seen = await page.evaluate(() => (window as any).__pages);
  expect(seen.most).toBe(2);
  expect(seen.shown.filter((url: string) => url === held[0].url)).toEqual([]);
});

const SILENT = "<!doctype html><title>silent</title>";

test("a new page that never answers is given up; the player on the stage works on", async ({ page }) => {
  test.slow();
  let silent = false;
  await page.route(PAGE, (route) => (silent ? route.fulfill({ contentType: "text/html", body: SILENT }) : route.continue()));
  await openTitle(page);
  silent = true;
  const src = (await frame(page).getAttribute("src"))!;
  await setTheme(page, { title_positioning: { anchor: "top_center", offset: { x: 0, y: 60 } } });
  await expect(next(page)).toHaveCount(1);
  await ready(page);
  await expect(next(page)).toHaveCount(0, { timeout: 20_000 });
  await expect(frame(page)).toHaveAttribute("src", src);
  await ready(page);
  let at = await take(page);
  silent = false;
  await page.mouse.move(at.x + 30, at.y, { steps: 3 });
  await drop(page);
  expect((await place(page)).offset.x).toBeGreaterThan(30);
  // The next edit loads a page again, and that one comes in.
  await expect(frame(page)).not.toHaveAttribute("src", src);
  await ready(page);
  at = await take(page);
  await drop(page);
});

test("a silent page the stage has to wait for is asked for again, with the old picture kept", async ({ page }) => {
  test.slow();
  let asked = 0;
  let edited = false;
  await page.route(PAGE, (route) => {
    if (!edited) return route.continue();
    asked += 1;
    return asked === 1 ? route.fulfill({ contentType: "text/html", body: SILENT }) : route.continue();
  });
  await openTitle(page);
  edited = true;
  const src = (await frame(page).getAttribute("src"))!;
  await page.evaluate(() =>
    (window as unknown as Win).__VN_EDITOR_STORE__.getState().mutateProject((project: any) => ({ ...project, meta: { ...project.meta, title: "Another name" } })));
  await expect(page.getByTestId("visual-updating")).toBeVisible();
  await expect(frame(page)).toHaveAttribute("src", src);
  await expect(frame(page)).not.toHaveAttribute("src", src, { timeout: 20_000 });
  expect(asked).toBe(2);
  await ready(page);
  await expect(page.getByTestId("visual-updating")).toHaveCount(0);
});

test("the screen, its tab and what was scrolled stay when the new page comes in", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 640 });
  await openTitle(page);
  await page.getByTestId("strip-card-settings").click();
  await ready(page);
  await page.evaluate(() => {
    const store = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    store.setVisualSelectedId("options.tabs");
    store.setVisualOptionsTab(1);
  });
  await expect(frame(page)).toHaveAttribute("src", /screen=settings&options_tab=1/);
  await ready(page);
  const scrolled = () => page.evaluate(() => {
    const panel = [...document.querySelectorAll<HTMLElement>(".v2-panel, .v2-panel *")].filter((node) => node.scrollTop > 0).map((node) => node.scrollTop);
    return { cards: document.querySelector(".v2-strip-cards")!.scrollLeft, panel };
  });
  await page.evaluate(() => {
    document.querySelector(".v2-strip-cards")!.scrollLeft = 60;
    for (const node of document.querySelectorAll<HTMLElement>(".v2-panel, .v2-panel *")) node.scrollTop = 40;
  });
  const before = await scrolled();
  expect(before.cards).toBeGreaterThan(0);
  expect(before.panel.length).toBeGreaterThan(0);
  const src = (await frame(page).getAttribute("src"))!;
  await setTheme(page, { background_color: "#203040" });
  await expect(frame(page)).not.toHaveAttribute("src", src);
  await ready(page);
  await expect(frame(page)).toHaveAttribute("src", /screen=settings&options_tab=1/);
  expect(await scrolled()).toEqual(before);
  const store = await page.evaluate(() => {
    const { visualSelectedId, visualOptionsTab } = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    return { visualSelectedId, visualOptionsTab };
  });
  expect(store).toEqual({ visualSelectedId: "options.tabs", visualOptionsTab: 1 });
});

test("an answer of the old page that arrives after the new one came in is dropped", async ({ page }) => {
  const pages = await holdPages(page);
  await openTitle(page);
  pages.hold();
  await page.evaluate(() =>
    (window as unknown as Win).__VN_EDITOR_STORE__.getState().mutateProject((project: any) => ({ ...project, meta: { ...project.meta, title: "Another name" } })));
  await expect(next(page)).toHaveCount(1);
  // Whatever the overlay asks the new page, the old one "answers" first: with
  // the same number, a higher count of states and the title in a corner.
  await page.evaluate(() => {
    const old = document.querySelector<HTMLIFrameElement>('iframe[title="player-preview"]')!.contentWindow!;
    const state = ((window as any).__late = { sent: 0 });
    new MutationObserver(() => {
      const frame = document.querySelector<HTMLIFrameElement>('iframe[title="player-preview"]');
      const now = frame?.contentWindow as any;
      if (!now || now === old || now.__wrapped) return;
      now.__wrapped = true;
      now.addEventListener("message", (event: MessageEvent) => {
        if (event.data?.type !== "vn-preview-visual" || event.data.op !== "elements") return;
        state.sent += 1;
        window.dispatchEvent(new MessageEvent("message", {
          source: old,
          data: {
            type: "vn-preview-visual-result", seq: event.data.seq, op: "elements", screen: "title", state: "title", revision: 900,
            layout: { viewport: { w: 1280, h: 720 }, area: { x: 0, y: 0, w: 1, h: 1 }, scaling: "native", scale_x: 1, scale_y: 1, font_scale: 1, base_width: 1280, base_height: 720 },
            elements: [{ id: "title.title", rect: { x: 0, y: 0, w: 0.05, h: 0.05 } }],
          },
        }));
      }, true);
    }).observe(document.body, { attributes: true, childList: true, subtree: true });
  });
  pages.arrive();
  await ready(page);
  await expect.poll(() => page.evaluate(() => (window as any).__late.sent)).toBeGreaterThan(0);
  await ready(page);
  const text = page.frameLocator('iframe[title="player-preview"]').locator('[data-mock-text="title.title"]');
  const [drawn, framed] = [(await text.boundingBox())!, (await outline(page).boundingBox())!];
  expect(Math.abs(drawn.x + drawn.width / 2 - framed.x - framed.width / 2)).toBeLessThan(2);
});

test("a drag goes on through an edit that leaves the element where it is", async ({ page }) => {
  const pages = await holdPages(page);
  await openTitle(page);
  pages.hold();
  const at = await take(page);
  await page.mouse.move(at.x + 20, at.y + 10, { steps: 3 });
  await holdSwaps(page);
  await setTheme(page, { background_color: "#203040" });
  await expect(overlay(page)).toHaveAttribute("data-visual-player", "waiting");
  await expect(handle(page)).toBeVisible();
  await page.evaluate(() => (window as any).__letSwap());
  await ready(page);
  await page.mouse.move(at.x + 40, at.y + 20, { steps: 3 });
  await drop(page);
  const now = await place(page);
  expect(now.offset.x).toBeGreaterThan((await inGame(page, 40)) - 2);
  pages.arrive();
});

test("a player on the stage that misses the first questions is asked again", async ({ page }) => {
  await page.route(PAGE, async (route) => {
    const response = await route.fetch();
    const gate = 'if (data.type !== "vn-preview-visual" || typeof data.seq !== "number") return;';
    const body = await response.text();
    expect(body).toContain(gate);
    await route.fulfill({ response, body: body.replace(gate, `${gate} if (data.op === "elements" && (window.__missed = (window.__missed || 0) + 1) < 3) return;`) }).catch(() => undefined);
  });
  await openTitle(page);
  await ready(page);
});

test("a resize held while the new page comes in goes on and writes the whole way", async ({ page }) => {
  let held = false;
  let arrive = () => {};
  const gate = new Promise<void>((resolve) => { arrive = resolve; });
  await page.route(/mock-player\/index\.html\?.*\bscreen=game\b/, async (route) => {
    if (held) await gate;
    await route.continue().catch(() => undefined);
  });
  await openTitle(page);
  await page.getByTestId("strip-card-game").click();
  await expect(frame(page)).toHaveAttribute("src", /screen=game/);
  await ready(page);
  await page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().setVisualSelectedId("game.dialogue.box"));
  const corner = page.getByTestId("visual-handle-se");
  const size = () => page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().snapshot.theme.dialogue?.box?.layout ?? null);
  const pull = async (dx: number, dy: number, between = async () => {}) => {
    const box = (await corner.boundingBox())!, at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.keyboard.down("Alt");
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + dx / 2, at.y + dy / 2, { steps: 2 });
    await between();
    await page.mouse.move(at.x + dx, at.y + dy, { steps: 2 });
    await drop(page);
  };
  await expect(corner).toBeVisible();
  held = true;
  const src = (await frame(page).getAttribute("src"))!;
  await pull(-40, -20);
  await ready(page);
  const first = (await size())!, box = (await outline(page).boundingBox())!;
  await pull(-30, -10, async () => {
    arrive();
    await expect(frame(page)).not.toHaveAttribute("src", src);
    await expect(next(page)).toHaveCount(0);
  });
  await ready(page);
  // The whole pull is written, from the frame it took (the mock draws this box
  // in one size, whatever its theme says).
  const second = (await size())!;
  expect(second).not.toEqual(first);
  expect(Math.abs(second.width - (await inGame(page, box.width - 30)))).toBeLessThan(2);
  expect(Math.abs(second.height - (await inGame(page, box.height - 10)))).toBeLessThan(2);
});

test("a drag that snaps lands in the same place when the new page comes in under it", async ({ page }) => {
  const pages = await holdPages(page);
  await openTitle(page);
  pages.hold();
  const src = (await frame(page).getAttribute("src"))!;
  let at = await take(page);
  await page.mouse.move(at.x + 60, at.y + 30, { steps: 3 });
  await drop(page);
  await ready(page);
  const start = await place(page), places: unknown[] = [];
  const box = await handleBox(page);
  at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  // First with the page still away, then with the page coming in halfway.
  for (const comes of [false, true]) {
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x - 30, at.y, { steps: 2 });
    if (comes) {
      pages.arrive();
      await expect(frame(page)).not.toHaveAttribute("src", src);
      await expect(next(page)).toHaveCount(0);
    }
    await page.mouse.move(at.x - 57, at.y, { steps: 2 });
    await expect(page.getByTestId(/^visual-snap-guide-/).first()).toBeVisible();
    await page.mouse.up();
    places.push(await place(page));
    expect(places[places.length - 1]).not.toEqual(start);
    if (comes) break;
    await page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().undo());
    expect(await place(page)).toEqual(start);
    await ready(page);
  }
  expect(places[1]).toEqual(places[0]);
});

test("an undone drag is drawn where it was before the next page comes", async ({ page }) => {
  const pages = await holdPages(page);
  await openTitle(page);
  const src = (await frame(page).getAttribute("src"))!;
  const letters = page.frameLocator('iframe[title="player-preview"]').locator('[data-mock-text="title.title"]');
  const old = (await letters.boundingBox())!;
  const at = await take(page);
  await page.mouse.move(at.x + 60, at.y + 30, { steps: 3 });
  await drop(page);
  // This page was loaded for the dragged title; the one for the undo stays away.
  await expect(frame(page)).not.toHaveAttribute("src", src);
  await expect(next(page)).toHaveCount(0);
  await ready(page);
  pages.hold();
  await page.getByTestId("history-undo").click();
  expect(await place(page)).toBeNull();
  await ready(page);
  expect(Math.abs((await letters.boundingBox())!.x - old.x)).toBeLessThan(1);
  await expect.poll(async () => Math.abs((await outline(page).boundingBox())!.x - old.x)).toBeLessThan(1);
  pages.arrive();
});
