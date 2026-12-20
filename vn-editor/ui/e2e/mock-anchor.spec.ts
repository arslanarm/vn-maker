// #ct5qqije: the web mock places a positioned element as vn-player's
// `layout::placed_rect` does: the element's `anchor` point sits on the same
// point of the screen, moved by `offset` theme units, clamped on screen.
// - A drag by (dx, dy) moves the drawn element and its frame by (dx, dy);
//   «Reset position» puts both back.
// - An explicit non-default anchor in the theme draws where the player
//   computes it (numbers worked out from `placed_rect` below).
// Each runs in English and Russian.
import { expect, test, type Locator, type Page } from "@playwright/test";

type Lang = "en" | "ru";
type Box = { x: number; y: number; width: number; height: number };
type Win = { __VN_EDITOR_STORE__: { getState: () => any } };
const T = {
  en: { open: "Open demo project", screens: "Screens" },
  ru: { open: "Открыть демо-проект", screens: "Экраны" },
} as const;

const player = (page: Page) => page.frameLocator('iframe[title="player-preview"]');
const store = (page: Page) => page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().snapshot.theme);

async function openScreens(page: Page, lang: Lang) {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  if (lang === "ru") await page.getByTestId("language-switch").selectOption("ru");
  await page.getByRole("button", { name: T[lang].open }).click();
  await page.getByRole("button", { name: T[lang].screens, exact: true }).click();
  await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
}

async function box(locator: Locator): Promise<Box> {
  await expect(locator).toBeVisible();
  return (await locator.boundingBox())!;
}

/** A node inside the preview, in page pixels; `ink` measures its letters. */
async function drawn(page: Page, selector: string, ink = false): Promise<Box> {
  const node = player(page).locator(selector);
  await expect(node).toBeVisible();
  const inFrame = await node.evaluate((element, letters) => {
    let r: DOMRect;
    if (letters) {
      const range = document.createRange();
      range.selectNodeContents(element);
      r = range.getBoundingClientRect();
    } else r = element.getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height };
  }, ink);
  const iframe = (await page.locator('iframe[title="player-preview"]').boundingBox())!;
  return { x: iframe.x + inFrame.x, y: iframe.y + inFrame.y, width: inFrame.width, height: inFrame.height };
}

const swaps = async (page: Page) => Number(await page.locator('iframe[title="player-preview"]').getAttribute("data-preview-swaps"));

/**
 * Waits until the preview took another swap than `since` and is ready: until
 * then the frame and the drawing may still show the theme before the edit
 * (a stale `data-preview-ready="1"`, or the drag's own draft frame).
 */
async function settled(page: Page, since: number) {
  // The count starts again from 0 when the preview's address changes (a
  // dragged element's offset is in it), so wait for another count.
  await expect.poll(() => swaps(page)).not.toBe(since);
  await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("data-preview-ready", "1");
}

/** Polls until `a` is `b` moved by (dx, dy), ±1 px on both axes. */
async function movedBy(get: () => Promise<Box>, from: Box, dx: number, dy: number) {
  await expect.poll(async () => {
    const now = await get();
    return Math.abs(now.x - from.x - dx) <= 1 && Math.abs(now.y - from.y - dy) <= 1;
  }).toBe(true);
}

/** The preview's 1280×720 stage, in page pixels. */
const stage = (page: Page) => drawn(page, "#still-stage");

function near(actual: number, expected: number, what: string, slack = 1) {
  expect(Math.abs(actual - expected), `${what}: ${actual} vs ${expected}`).toBeLessThanOrEqual(slack);
}

async function dragMove(page: Page, dx: number, dy: number) {
  const handle = await box(page.getByTestId("visual-drag-move"));
  const x = handle.x + handle.width / 2;
  const y = handle.y + handle.height / 2;
  // Alt: no snapping to guides, so the element follows the pointer exactly.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.keyboard.down("Alt");
  await page.mouse.move(x + dx, y + dy, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up("Alt");
}

type Case = {
  id: string;
  card: string;
  /** Theme path of its positioning. */
  read: (theme: any) => unknown;
  /** What the mock draws for it. */
  node: string;
  ink?: boolean;
  /** Where to click to select it, as a fraction of the stage. */
  at?: [number, number];
  dx: number;
  dy: number;
  /** Has «Reset position» (a dragged quick menu offers its own way back instead). */
  reset: boolean;
  /** The still address's parameter that carries its offset (`mock.ts`). */
  param: string;
};

const CASES: Case[] = [
  { id: "title.title", card: "title", read: (t) => t?.title?.title_positioning, node: '[data-mock-text="title.title"]', ink: true, dx: 60, dy: 40, reset: true, param: "title_off" },
  { id: "game.dialogue.box", card: "game", read: (t) => t?.dialogue?.box?.positioning, node: '[data-mock-place="game.dialogue.box"]', at: [0.95, 0.8], dx: -24, dy: -50, reset: true, param: "dlg_off" },
  { id: "game.quick.inline", card: "game", read: (t) => t?.quick_bar?.positioning, node: '[data-mock-place="game.quick.inline"]', at: [0.004, 0.15], dx: 40, dy: -80, reset: false, param: "qb_off" },
];

for (const lang of ["en", "ru"] as Lang[]) {
  for (const c of CASES) {
    test(`${lang}: dragging ${c.id} by (${c.dx}, ${c.dy}) moves the drawing and its frame by as much`, async ({ page }) => {
      await openScreens(page, lang);
      await page.getByTestId(`strip-card-${c.card}`).click();
      const overlay = page.getByTestId("visual-overlay");
      await expect(overlay).toHaveAttribute("data-visual-supported", "1");
      expect(c.read(await store(page)) ?? null).toBeNull();
      await expect.poll(() => swaps(page)).toBeGreaterThan(0);
      await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("data-preview-ready", "1");
      const before = await drawn(page, c.node, c.ink);
      const fx = c.at ? c.at[0] : 0.5;
      const fy = c.at ? c.at[1] : 0.5;
      await page.mouse.click(before.x + before.width * fx, before.y + before.height * fy);
      const selected = page.getByTestId("visual-outline-selected");
      await expect(selected).toHaveAttribute("data-visual-element-id", c.id);
      const frameBefore = await box(selected);

      const dragged = await swaps(page);
      await dragMove(page, c.dx, c.dy);
      await expect.poll(async () => c.read(await store(page)) ?? null).not.toBeNull();
      await settled(page, dragged);
      // Then it reloads at an address with the offset: measure that one.
      await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("src", new RegExp(`${c.param}=`));
      await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("data-preview-ready", "1");
      await expect(selected).toHaveAttribute("data-visual-element-id", c.id);

      // The frame, and what is drawn, both moved by the drag.
      await movedBy(() => box(selected), frameBefore, c.dx, c.dy);
      await movedBy(() => drawn(page, c.node, c.ink), before, c.dx, c.dy);

      // «Reset position» puts both back.
      if (!c.reset) return;
      const moved = await swaps(page);
      await page.getByTestId("visual-reset-position").click();
      await expect.poll(async () => c.read(await store(page)) ?? null).toBeNull();
      await settled(page, moved);
      await expect(page.locator('iframe[title="player-preview"]')).not.toHaveAttribute("src", new RegExp(`${c.param}=`));
      await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("data-preview-ready", "1");
      await movedBy(() => drawn(page, c.node, c.ink), before, 0, 0);
      await movedBy(() => box(selected), frameBefore, 0, 0);
    });
  }

  test(`${lang}: a theme anchor other than the default draws where the player puts it`, async ({ page }) => {
    await openScreens(page, lang);
    // vn-player `layout::placed_rect` on the 1280×720 screen (area = screen,
    // scale 1): anchor point (fx·1280 + offset.x, fy·720 + offset.y), minus
    // (fx·w, fy·h) of the element, clamped on screen.
    // - dialogue box 1177.6×172.8 (92 % × 24 %), bottom_right, offset (−20, −10):
    //   x = 1280 − 20 − 1177.6 = 82.4, y = 720 − 10 − 172.8 = 537.2;
    // - title text, top_left, offset (40, 30): x = 40, y = 30 whatever its size;
    // - quick menu 1024×50.4 (80 % × 7 %), center_right, offset (−16, −200):
    //   x = 1280 − 16 − 1024 = 240, y = 360 − 200 − 25.2 = 134.8.
    await page.evaluate(() => {
      const state = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
      const theme = state.snapshot.theme;
      state.updateTheme({
        ...theme,
        dialogue: { ...theme.dialogue, box: { ...theme.dialogue.box, positioning: { anchor: "bottom_right", offset: { x: -20, y: -10 } } } },
        title: { ...theme.title, title_positioning: { anchor: "top_left", offset: { x: 40, y: 30 } } },
        quick_bar: { ...theme.quick_bar, positioning: { anchor: "center_right", offset: { x: -16, y: -200 } } },
      });
    });
    const at = (s: Box, x: number, y: number) => ({ x: s.x + (x / 1280) * s.width, y: s.y + (y / 720) * s.height });

    await page.getByTestId("strip-card-title").click();
    // The still's address carries the offset (`mock.ts`): until it does, the
    // preview reloads once more and a click in between is lost.
    await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("src", /title_off=40,30,top_left/);
    await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-supported", "1");
    let s = await stage(page);
    let want = at(s, 40, 30);
    await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("data-preview-ready", "1");
    await movedBy(() => drawn(page, '[data-mock-text="title.title"]', true), { ...want, width: 0, height: 0 }, 0, 0);
    const title = await drawn(page, '[data-mock-text="title.title"]', true);
    near(title.x, want.x, "title x");
    near(title.y, want.y, "title y");
    await page.mouse.click(title.x + title.width / 2, title.y + title.height / 2);
    const selected = page.getByTestId("visual-outline-selected");
    await expect(selected).toHaveAttribute("data-visual-element-id", "title.title");
    const titleFrame = await box(selected);
    expect(titleFrame.x).toBeLessThanOrEqual(title.x + 1.5);
    expect(titleFrame.y).toBeLessThanOrEqual(title.y + 1.5);
    expect(titleFrame.x + titleFrame.width).toBeGreaterThanOrEqual(title.x + title.width - 1.5);
    expect(titleFrame.y + titleFrame.height).toBeGreaterThanOrEqual(title.y + title.height - 1.5);

    await page.getByTestId("strip-card-game").click();
    await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("src", /dlg_off=-20,-10,bottom_right.*qb_off=-16,-200,center_right/);
    await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-supported", "1");
    s = await stage(page);
    want = at(s, 82.4, 537.2);
    await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("data-preview-ready", "1");
    await movedBy(() => drawn(page, '[data-mock-place="game.dialogue.box"]'), { ...want, width: 0, height: 0 }, 0, 0);
    const line = await drawn(page, '[data-mock-place="game.dialogue.box"]');
    near(line.x, want.x, "dialogue x");
    near(line.y, want.y, "dialogue y");
    await page.mouse.click(line.x + line.width - 10, line.y + line.height * 0.7);
    await expect(selected).toHaveAttribute("data-visual-element-id", "game.dialogue.box");
    const lineFrame = await box(selected);
    near(lineFrame.x, want.x, "dialogue frame x", 1.5);
    near(lineFrame.y, want.y, "dialogue frame y", 1.5);

    want = at(s, 240, 134.8);
    const quick = await drawn(page, '[data-mock-place="game.quick.inline"]');
    near(quick.x, want.x, "quick menu x");
    near(quick.y, want.y, "quick menu y");
    // The bar itself, left of its first button.
    await page.mouse.click(want.x + 3, want.y + 3);
    await expect(selected).toHaveAttribute("data-visual-element-id", "game.quick.inline");
    const bar = await box(selected);
    near(bar.x, want.x, "quick menu frame x", 1.5);
    near(bar.y, want.y, "quick menu frame y", 1.5);
  });
}
