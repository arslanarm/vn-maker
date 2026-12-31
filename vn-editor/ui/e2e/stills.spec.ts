import { expect, test, type Page } from "@playwright/test";
import { STILL_REFRESH_MS } from "../src/visual/stillRules";

type LogEntry = { name: string; screen?: string; step?: string; exit?: boolean; title?: string; unchanged: boolean };

const log = (page: Page) =>
  page.evaluate(() => (window as unknown as { __vnStillLog?: LogEntry[] }).__vnStillLog ?? []) as Promise<LogEntry[]>;
const drawn = async (page: Page) => (await log(page)).filter((entry) => !entry.unchanged).length;

async function openDemo(page: Page, tab?: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  if (tab) await page.getByRole("button", { name: tab, exact: true }).click();
}

const thumb = (page: Page, screen: string) => page.getByTestId(`strip-card-${screen}`).locator(".v2-screen-thumb");
const picture = (page: Page, screen: string) => thumb(page, screen).locator("img").getAttribute("src");

/** Change the saved theme the way a form does. */
const setTitleColour = (page: Page, colour: string) =>
  page.evaluate((value) => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    const theme = structuredClone(store.snapshot.theme ?? {});
    theme.title = { ...theme.title, background_color: value };
    store.updateTheme(theme);
  }, colour);

/** Wide enough for all ten cards: those out of view are not drawn. */
const wide = { width: 1800, height: 900 };

test("every Screens card shows the player's still, drawn once, and follows the theme", async ({ page }) => {
  await page.setViewportSize(wide);
  await openDemo(page, "Screens");
  const thumbs = page.locator(".v2-screen-thumb");
  await expect(thumbs).toHaveCount(10);
  await expect(page.locator('.v2-screen-thumb[data-still="1"]')).toHaveCount(10);
  expect((await log(page)).filter((entry) => entry.screen && !entry.unchanged)).toHaveLength(10);

  // Another screen on the stage reloads the player, but no card is drawn again.
  const before = await drawn(page);
  const asked = (await log(page)).length;
  await page.getByTestId("strip-card-help").click();
  await expect.poll(async () => (await log(page)).length).toBeGreaterThanOrEqual(asked + 10);
  expect(await drawn(page)).toBe(before);

  const old = await picture(page, "title");
  await setTitleColour(page, "#123456");
  await expect.poll(() => picture(page, "title")).not.toBe(old);
  expect((await log(page)).filter((entry) => entry.screen === "title").at(-1)?.title).toBe("#123456");
});

test("a burst of edits asks for each card once", async ({ page }) => {
  await page.setViewportSize(wide);
  await openDemo(page, "Screens");
  await expect(page.locator('.v2-screen-thumb[data-still="1"]')).toHaveCount(10);
  const before = await drawn(page);
  for (let i = 0; i < 8; i += 1) await setTitleColour(page, `#10203${i}`);
  await expect
    .poll(async () => (await log(page)).filter((entry) => entry.screen && entry.title === "#102037").length)
    .toBeGreaterThanOrEqual(10);
  expect((await drawn(page)) - before).toBe(10);
});

/** A slow machine: the cards' wait after the last edit runs out while the new
 * preview page is still coming in. The page before it is not asked then: its
 * pictures would be thrown away and drawn again. */
test("a burst of edits asks for each card once on a slow machine too", async ({ page }) => {
  await page.setViewportSize(wide);
  await openDemo(page, "Screens");
  await expect(page.locator('.v2-screen-thumb[data-still="1"]')).toHaveCount(10);
  const cards = await page.locator(".v2-screen-thumb img").evaluateAll((images) => images.map((image) => image.getAttribute("src")));
  const before = (await log(page)).length;
  const player = page.locator('iframe[title="player-preview"]');
  const old = (await player.getAttribute("src"))!;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
  for (let i = 0; i < 8; i += 1) await setTitleColour(page, `#10203${i}`);
  // The page of the last edit loads, takes the stage, and only then draws the cards.
  await expect(player).not.toHaveAttribute("src", old, { timeout: 30_000 });
  await expect(page.locator('iframe[title="player-preview-next"]')).toHaveCount(0);
  await expect.poll(async () => (await log(page)).slice(before).some((entry) => entry.title === "#102037")).toBe(true);
  // Every card ends with a new picture, and each was drawn once, with the last edit.
  // They are drawn one after another, so each is waited for by itself.
  const pictures = page.locator(".v2-screen-thumb img");
  for (let i = 0; i < cards.length; i += 1) await expect(pictures.nth(i)).not.toHaveAttribute("src", cards[i]!);
  const asked = (await log(page)).slice(before).filter((entry) => !entry.unchanged);
  expect(asked.map((entry) => entry.title)).toEqual(Array(10).fill("#102037"));
  expect(new Set(asked.map((entry) => entry.screen)).size).toBe(10);
});

const PAGE = /mock-player\/index\.html\?.*\bscreen=title\b/;
const SILENT = "<!doctype html><title>silent</title>";

test("when the new preview page never answers, the one that stays draws the cards", async ({ page }) => {
  await page.setViewportSize(wide);
  await openDemo(page, "Screens");
  await expect(page.locator('.v2-screen-thumb[data-still="1"]')).toHaveCount(10);
  await page.route(PAGE, (route) => route.fulfill({ contentType: "text/html", body: SILENT }));
  const old = await picture(page, "title");
  await setTitleColour(page, "#123456");
  await expect(page.locator('iframe[title="player-preview-next"]')).toHaveCount(1);
  await expect.poll(() => picture(page, "title"), { timeout: 20_000 }).not.toBe(old);
  expect((await log(page)).filter((entry) => entry.screen === "title").at(-1)?.title).toBe("#123456");
});

test("hover and keyboard focus show the card's own picture larger, never over the card", async ({ page }) => {
  await openDemo(page, "Screens");
  const preview = page.getByTestId("screen-hover-preview");
  for (const screen of ["settings", "backlog"]) {
    await thumb(page, screen).scrollIntoViewIfNeeded();
    await expect(thumb(page, screen)).toHaveAttribute("data-still", "1");
    const card = page.getByTestId(`strip-card-${screen}`);
    await card.hover();
    await expect(preview).toBeVisible();
    expect(await preview.locator("img").getAttribute("src")).toBe(await picture(page, screen));
    const [large, small] = [(await preview.boundingBox())!, (await card.boundingBox())!];
    expect(large.width).toBeGreaterThan(small.width * 2);
    expect(large.y + large.height).toBeLessThanOrEqual(small.y);
    expect(large.x).toBeGreaterThanOrEqual(0);
    expect(large.x + large.width).toBeLessThanOrEqual(1280);
  }
  const before = await drawn(page);
  await page.mouse.move(640, 300);
  await expect(preview).toHaveCount(0);

  await page.getByTestId("strip-card-title").focus();
  await page.keyboard.press("Tab");
  await expect(preview).toHaveAttribute("data-card", "screen:settings");
  // Tab to the last card scrolls the strip; the picture follows its card.
  for (let i = 0; i < 8; i += 1) await page.keyboard.press("Tab");
  await expect(preview).toHaveAttribute("data-card", "screen:backlog");
  const last = (await page.getByTestId("strip-card-backlog").boundingBox())!;
  await expect.poll(async () => {
    const box = (await preview.boundingBox())!;
    return box.y + box.height <= last.y && box.x <= last.x && box.x + box.width >= last.x + last.width;
  }).toBe(true);
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  expect(await drawn(page)).toBe(before);
});

test("a chosen screen is never covered by its large picture", async ({ page }) => {
  await openDemo(page, "Screens");
  const preview = page.getByTestId("screen-hover-preview");
  const card = (screen: string) => page.getByTestId(`strip-card-${screen}`);
  for (const screen of ["settings", "save"]) await expect(thumb(page, screen)).toHaveAttribute("data-still", "1");
  const blue = await card("title").evaluate((element) => getComputedStyle(element).borderTopColor);

  // Crossing the strip opens nothing; a pause does, and a neighbour follows at once.
  await page.evaluate(() => {
    const seen: number[] = [];
    (window as unknown as { __seen: number[] }).__seen = seen;
    new MutationObserver(() => { if (document.querySelector(".v2-screen-hover")) seen.push(performance.now()); })
      .observe(document.body, { childList: true });
    for (const name of ["settings", "save"]) document.querySelector(`[data-testid="strip-card-${name}"]`)!
      .addEventListener("mouseenter", () => { (window as any).__entered = performance.now(); });
  });
  await card("settings").hover();
  await expect(preview).toBeVisible();
  const waited = await page.evaluate(() => (window as any).__seen[0] - (window as any).__entered);
  expect(waited).toBeGreaterThanOrEqual(240);
  // Only the selected card is blue: the hovered one is grey, border and ground.
  const greys = await card("settings").evaluate((element) => {
    const style = getComputedStyle(element);
    return [style.borderTopColor, style.backgroundColor].map((colour) => colour.match(/\d+/g)!.map(Number));
  });
  expect(await card("settings").evaluate((element) => getComputedStyle(element).borderTopColor)).not.toBe(blue);
  for (const [red, , blueness] of greys) expect(blueness - red).toBeLessThan(12);

  // The click closes it, and it stays closed while the pointer rests there.
  await card("settings").click();
  await expect(card("settings")).toHaveClass(/active/);
  await expect(preview).toHaveCount(0);
  const shown = await page.evaluate(() => (window as any).__seen.length);
  const box = (await card("settings").boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 20);
  // Leaving and coming back to the screen on the stage shows nothing either.
  await page.mouse.move(640, 300);
  await card("settings").hover();
  await page.evaluate(() => new Promise((done) => setTimeout(done, 600)));
  expect(await page.evaluate(() => (window as any).__seen.length)).toBe(shown);

  // Keyboard: focus shows it at once, Enter and Space close it.
  await page.mouse.move(640, 300);
  await card("settings").focus();
  for (const [screen, key] of [["save", "Enter"], ["load", "Space"]]) {
    await page.keyboard.press("Tab");
    await expect(preview).toHaveAttribute("data-card", `screen:${screen}`);
    await page.keyboard.press(key);
    await expect(card(screen)).toHaveClass(/active/);
    await expect(preview).toHaveCount(0);
  }
});

test("moment cards show the whole frame at 1440", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openDemo(page);
  const box = (await page.locator(".v2-moment-pic").first().boundingBox())!;
  expect(box.width / box.height).toBeCloseTo(16 / 9, 1);
  // The larger cards still leave the music bar and the next scenes in the strip.
  await expect(page.locator(".v2-music-label")).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId("moment-next")).toBeInViewport({ ratio: 1 });
});

test("style cards show the stage's screen in each style without touching the project", async ({ page }) => {
  await page.setViewportSize(wide);
  await openDemo(page, "Screens");
  await expect(page.locator('.v2-screen-thumb[data-still="1"]')).toHaveCount(10);
  const strip = await picture(page, "title");
  await page.getByRole("button", { name: "Styles", exact: true }).click();
  const cards = page.locator(".style-card-thumb");
  await expect(cards).toHaveCount(6);
  // Keep the pointer off the cards so no style is being tried on while they
  // are checked. A try swaps the style into the same player and its stills
  // keep coming (#5viqyvy3, e2e/style-hover.spec.ts).
  await page.mouse.move(1, 1);
  for (const card of await cards.all()) {
    await card.scrollIntoViewIfNeeded();
    await expect(card).toHaveAttribute("data-still", "1");
  }
  const sources = await cards.locator("img").evaluateAll((images) => images.map((image) => (image as HTMLImageElement).src));
  expect(new Set(sources).size).toBe(6);

  // Trying a style on changes the stage, not the strip and not the project.
  await page.getByTestId("style-card-paper").locator("button.style-card-main").click();
  await expect(page.getByTestId("style-apply")).toBeEnabled();
  expect(await picture(page, "title")).toBe(strip);
  const state = await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    return { dirty: store.dirty, canUndo: store.canUndo };
  });
  expect(state).toEqual({ dirty: false, canUndo: false });
});

test("cards keep their stand-ins with a player that draws no stills", async ({ page }) => {
  await page.route("**/mock-player/index.html*", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace(/moment_stills: /, "no_stills: ") });
  });
  await openDemo(page);
  await expect(page.getByTestId("moment-0").locator(".v2-moment-still")).toHaveAttribute("data-still", "0");
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.getByRole("button", { name: "Styles", exact: true }).click();
  await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("data-preview-ready", "1");
  await expect(page.getByTestId("style-thumb-drawn-paper")).toBeVisible();
  await expect(page.locator('[data-still="1"]')).toHaveCount(0);
  expect(await log(page)).toEqual([]);
});

test("moment cards show stills and an edited line redraws only its own card", async ({ page }) => {
  await openDemo(page);
  const pictures = page.locator(".v2-moment-still");
  await expect(page.getByTestId("moment-0").locator(".v2-moment-still")).toHaveAttribute("data-still", "1");
  await expect(pictures.locator('xpath=self::*[@data-still="0"]')).toHaveCount(0);
  // The demo's first scene ends with a choice: its card asks for the choice.
  expect((await log(page)).filter((entry) => entry.exit)).toHaveLength(1);
  const first = await pictures.first().locator("img").getAttribute("src");
  const before = (await log(page)).length;
  const edited = await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    const lines = store.snapshot.project.scenes[store.sceneId].steps.filter((step: any) => step.type === "line");
    const last = lines.at(-1).id;
    store.mutateProject((project: any) => {
      const scene = project.scenes[store.sceneId];
      const steps = scene.steps.map((step: any) => (step.id === last ? { ...step, text: "A new last line" } : step));
      return { ...project, scenes: { ...project.scenes, [scene.id]: { ...scene, steps } } };
    });
    return last;
  });
  await expect.poll(async () => (await log(page)).slice(before).some((entry) => entry.step === edited && !entry.unchanged)).toBe(true);
  expect(await pictures.first().locator("img").getAttribute("src")).toBe(first);
  const steps = (await log(page)).slice(before).filter((entry) => !entry.unchanged).map((entry) => entry.step);
  expect(steps.filter((step) => step === edited)).toHaveLength(1);
});

/** An edit shown in place, then a new file and a line that uses it: the stage
 * needs a new page while the cards already wait to ask for the first edit. */
async function editThenReload(page: Page, last: string) {
  for (let i = 0; i < 5; i += 1) await setTitleColour(page, `#10203${i}`);
  await expect(page.getByTestId("preview-frame")).toHaveAttribute("data-still-settled", "1");
  await page.evaluate(async (text) => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    const state = store.getState();
    await state.api.assetsImport({ kind: "image", sources: [{ kind: "bytes", name: "new.png", bytes: [137, 80, 78, 71] }] });
    await state.refreshAssets();
    for (const words of ["One", "Two", text]) {
      state.mutateProject((project: any) => {
        const scene = project.scenes.rooftop;
        const steps = scene.steps.map((step: any) => (step.id === "s4" ? { ...step, text: words } : step));
        return { ...project, scenes: { ...project.scenes, rooftop: { ...scene, steps } } };
      });
    }
  }, last);
}
const momentPictures = (page: Page) => page.locator(".v2-moment-still img").evaluateAll((images) => images.map((image) => image.getAttribute("src")));
const ANY_PAGE = /mock-player\/index\.html/;

for (const rate of [1, 6]) test(`moment cards wait for a new page that loads slowly and are drawn once (processor ${rate}x slower)`, async ({ page }) => {
  await page.setViewportSize(wide);
  await openDemo(page);
  await expect(page.locator('.v2-moment-still[data-still="1"]')).toHaveCount(3);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate });
  let arrive = () => {};
  const held = new Promise<void>((resolve) => { arrive = resolve; });
  let coming = 0;
  await page.route(ANY_PAGE, async (route) => {
    coming += 1;
    await held;
    await route.continue().catch(() => undefined);
  });
  const old = await momentPictures(page);
  const before = (await log(page)).length;
  await editThenReload(page, "Last words");
  await expect.poll(() => coming).toBe(1);
  // Longer than the cards wait after an edit: their timers were set before this one.
  await page.evaluate((ms) => new Promise<void>((resolve) => { window.setTimeout(resolve, ms); }), STILL_REFRESH_MS);
  expect((await log(page)).slice(before)).toEqual([]);
  arrive();
  await expect.poll(async () => (await momentPictures(page)).filter((src) => !old.includes(src)).length).toBe(3);
  const asked = (await log(page)).slice(before);
  expect(asked.map((entry) => entry.step ?? "exit")).toEqual(["s4", "s5", "exit"]);
  expect(asked.map((entry) => entry.title)).toEqual(Array(3).fill("#102034"));
  expect(asked[0].name).toBe("Last words");
});

test("moment cards are drawn by the page that stays when the new one never answers", async ({ page }) => {
  await page.setViewportSize(wide);
  await openDemo(page);
  await expect(page.locator('.v2-moment-still[data-still="1"]')).toHaveCount(3);
  await page.route(ANY_PAGE, (route) => route.fulfill({ contentType: "text/html", body: SILENT }));
  const old = await momentPictures(page);
  await editThenReload(page, "Last words");
  await expect
    .poll(async () => (await momentPictures(page)).filter((src) => !old.includes(src)).length, { timeout: 20_000 })
    .toBe(3);
  expect((await log(page)).at(-1)?.title).toBe("#102034");
});

test("the music label stays in view when the strip is scrolled to its end at 1440", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openDemo(page);
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    store.mutateProject((project: any) => {
      const scene = project.scenes[store.sceneId];
      const extra = Array.from({ length: 14 }, (_, i) => ({ id: `extra_${i}`, type: "line", text: `Extra line ${i}` }));
      return { ...project, scenes: { ...project.scenes, [scene.id]: { ...scene, steps: [...scene.steps, ...extra] } } };
    });
  });
  const strip = page.getByTestId("strip-moments");
  await expect(page.locator(".v2-moment-card").nth(14)).toBeAttached();
  await expect(page.locator(".v2-music-label")).toHaveCount(1);
  const scrolled = await strip.evaluate((element) => {
    element.scrollLeft = element.scrollWidth;
    return element.scrollLeft;
  });
  expect(scrolled).toBeGreaterThan(500);
  await expect(page.locator(".v2-music-label")).toBeInViewport({ ratio: 0.99 });
  // Painted, not clipped away by its bar.
  const painted = await page.locator(".v2-music-label").evaluate((label) => {
    const rect = label.getBoundingClientRect();
    return document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2) === label;
  });
  expect(painted).toBe(true);
});

test("a long scene keeps its moment cards whole on a compact window", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await openDemo(page);
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    store.mutateProject((project: any) => {
      const scene = project.scenes[store.sceneId];
      const extra = Array.from({ length: 14 }, (_, i) => ({ id: `extra_${i}`, type: "line", text: `Extra line ${i}` }));
      return { ...project, scenes: { ...project.scenes, [scene.id]: { ...scene, steps: [...scene.steps, ...extra] } } };
    });
  });
  await expect(page.locator(".v2-moment-card").nth(14)).toBeAttached();
  const strip = page.getByTestId("strip-moments");
  await expect(page.locator(".v2-moment-card").first()).toBeInViewport({ ratio: 0.99 });
  // What follows the scene is readable at the end of the strip.
  await strip.evaluate((element) => { element.scrollLeft = element.scrollWidth; });
  await expect(page.getByTestId("moment-next")).toBeInViewport({ ratio: 0.99 });
  expect((await page.getByTestId("moment-next").boundingBox())!.width).toBeGreaterThanOrEqual(200);
});
