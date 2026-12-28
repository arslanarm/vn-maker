// #t7xs49sz: a theme whose sizes are in screen pixels is laid out in the
// game's own window and shown scaled down as one picture; `stretch` and `fit`
// keep a player window of the preview's size.
import { expect, test, type Page } from "@playwright/test";
import { editInPreview } from "./preview";

type Win = { __VN_EDITOR_STORE__: { getState: () => any } };
const FRAME = 'iframe[title="player-preview"]';
const WINDOWS = [{ width: 1180, height: 760 }, { width: 1280, height: 800 }, { width: 1920, height: 1080 }];

async function openScreens(page: Page, scaling: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
  const now = await page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().snapshot.theme?.screen?.scaling ?? "native");
  if (now !== scaling) await editInPreview(page, () => page.evaluate((value) => {
    const store = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    const theme = structuredClone(store.snapshot.theme);
    theme.screen = { ...theme.screen, scaling: value };
    store.updateTheme(theme);
  }, scaling));
}

/** The player's own window, and where the preview draws it on the page. */
const frameSizes = (page: Page, selector = FRAME) => page.locator(selector).evaluate((node: HTMLIFrameElement) => {
  const box = node.getBoundingClientRect(), stage = node.parentElement!, around = stage.getBoundingClientRect();
  return {
    inner: [node.contentWindow!.innerWidth, node.contentWindow!.innerHeight],
    stage: [stage.clientWidth, stage.clientHeight],
    off: Math.max(Math.abs(box.width - stage.clientWidth), Math.abs(box.height - stage.clientHeight),
      Math.abs(box.left - around.left - stage.clientLeft), Math.abs(box.top - around.top - stage.clientTop)),
  };
});

for (const density of [1, 2]) test.describe(`density ${density}`, () => {
  test.use({ deviceScaleFactor: density });

  test("native: the player has the game's window at every panel width", async ({ page }) => {
    await openScreens(page, "native");
    for (const size of WINDOWS) {
      await page.setViewportSize(size);
      await expect.poll(async () => (await frameSizes(page)).off, `${size.width}`).toBeLessThan(0.6);
      expect((await frameSizes(page)).inner, `${size.width}`).toEqual([1280, 720]);
    }
    await page.getByRole("button", { name: "Scenes", exact: true }).click();
    const scene = '[data-testid="preview-frame"]';
    await expect.poll(async () => (await frameSizes(page, scene)).inner).toEqual([1280, 720]);
    expect((await frameSizes(page, scene)).off).toBeLessThan(0.6);
  });

  for (const scaling of ["stretch", "fit"]) test(`${scaling}: the player's window stays the preview's own size`, async ({ page }) => {
    await openScreens(page, scaling);
    for (const size of WINDOWS) {
      await page.setViewportSize(size);
      await expect.poll(async () => {
        const { inner, stage } = await frameSizes(page);
        return Math.abs(inner[0] - stage[0]) + Math.abs(inner[1] - stage[1]);
      }, `${size.width}`).toBeLessThanOrEqual(1);
    }
    await expect(page.locator(FRAME)).toHaveCSS("transform", "none");
  });

  test("native: a character dropped on the same place writes the same place at two panel widths", async ({ page }) => {
    const places: { x: number; y?: number }[] = [];
    const stage = page.getByTestId("story-stage");
    const sprite = page.locator('[data-stage-item^="game.sprite."]').first();
    const scene = '[data-testid="preview-frame"]';
    const position = () => page.evaluate(() => {
      const project = (window as unknown as Win).__VN_EDITOR_STORE__.getState().snapshot.project;
      return (Object.values(project.scenes).flatMap((item: any) => item.steps).find((step: any) => step.type === "show") as any).position;
    });
    await page.setViewportSize(WINDOWS[0]);
    await page.goto("/");
    await page.getByRole("button", { name: "Open demo project" }).click();
    await expect(sprite).toBeAttached({ timeout: 15_000 });
    await page.evaluate(() => {
      const store = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
      const theme = structuredClone(store.snapshot.theme);
      theme.screen = { ...theme.screen, scaling: "native" };
      store.updateTheme(theme);
    });
    const start = await position();
    const across = async () => {
      const box = (await stage.boundingBox())!, at = (await sprite.boundingBox())!;
      return (at.x + at.width / 2 - box.x) / box.width;
    };
    const home = await across();
    for (const size of [WINDOWS[0], WINDOWS[2]]) {
      await page.setViewportSize(size);
      await expect.poll(async () => { const now = await frameSizes(page, scene); return [...now.inner, now.off < 0.6]; }).toEqual([1280, 720, true]);
      // The undo of the drag before is drawn too, or the press below would miss.
      await expect.poll(async () => Math.abs((await across()) - home)).toBeLessThan(0.005);
      const box = (await stage.boundingBox())!, at = (await sprite.boundingBox())!;
      const from = { x: at.x + at.width / 2, y: at.y + at.height / 4 };
      // Alt: no snapping. The same part of the stage at both widths.
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.keyboard.down("Alt");
      await page.mouse.move(from.x + box.width * 0.1, from.y, { steps: 5 });
      await page.mouse.move(from.x + box.width * 0.2, from.y, { steps: 5 });
      await page.mouse.up();
      await page.keyboard.up("Alt");
      await expect.poll(position).not.toEqual(start);
      places.push(await position());
      await page.getByTestId("history-undo").click();
      await expect.poll(position).toEqual(start);
    }
    expect(Math.abs(places[0].x - places[1].x), JSON.stringify(places)).toBeLessThan(0.003);
  });

  test("native: a click selects what is under it and a drag snaps to the same line at every panel width", async ({ page }) => {
    await openScreens(page, "native");
    const title = page.frameLocator(FRAME).locator('[data-mock-text="title.title"]');
    const place = () => page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().snapshot.theme?.title?.title_positioning ?? null);
    const before = await place();
    const places: unknown[] = [];
    for (const size of WINDOWS) {
      const at = `${size.width}x${size.height}`;
      await page.setViewportSize(size);
      await expect.poll(async () => { const now = await frameSizes(page); return [...now.inner, now.off < 0.6]; }, at).toEqual([1280, 720, true]);
      // The undo of the drag before is drawn too, or the letters are measured
      // where they no longer are.
      await expect(page.getByTestId("visual-overlay"), at).toHaveAttribute("data-visual-player", "ready");
      const text = (await title.boundingBox())!, stage = (await page.locator(FRAME).boundingBox())!;
      await page.mouse.click(text.x + text.width / 2, text.y + text.height / 2);
      const outline = page.getByTestId("visual-outline-selected");
      await expect(outline, at).toHaveAttribute("data-visual-element-id", "title.title");
      // The frame lies on the letters.
      await expect.poll(async () => {
        const box = (await outline.boundingBox())!;
        return Math.max(Math.abs(box.x - text.x), Math.abs(box.x + box.width - text.x - text.width));
      }, at).toBeLessThan(3);
      const handle = (await page.getByTestId("visual-drag-move").boundingBox())!;
      const from = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
      // The same way on the picture at every width, in the game's pixels.
      const by = (x: number, y: number) => page.mouse.move(from.x + (x * stage.width) / 1280, from.y + (y * stage.height) / 720, { steps: 4 });
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await by(60, 40);
      await by(101.4, 61.4);
      await expect(page.getByTestId(/^visual-snap-guide-/).first(), at).toBeVisible();
      await page.mouse.up();
      await expect.poll(async () => JSON.stringify(await place()), at).not.toBe(JSON.stringify(before));
      places.push(await place());
      await page.getByTestId("history-undo").click();
      await expect.poll(async () => JSON.stringify(await place()), at).toBe(JSON.stringify(before));
    }
    expect(places[1]).toEqual(places[0]);
    expect(places[2]).toEqual(places[0]);
  });
});
