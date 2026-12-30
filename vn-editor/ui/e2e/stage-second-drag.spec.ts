// #qra592sy: on the stage of Scenes a drag that starts right after another one
// was counted from the place before it: the dialogue box and its size until the
// player had the edit of the theme, inserts and characters until it had
// reported where they are now. A drag now counts from the new place, or, while
// the frames are of the theme before, does not start.
import { expect, test, type Page } from "@playwright/test";

type Win = { __VN_EDITOR_STORE__: { getState: () => any } };
const TEXT = {
  en: { open: "Open demo project", updating: "Updating preview…" },
  ru: { open: "Открыть демо-проект", updating: "Превью обновляется…" },
} as const;
type Lang = keyof typeof TEXT;

const stage = (page: Page) => page.getByTestId("story-stage");
const handle = (page: Page) => page.getByTestId("visual-drag-move");
const outline = (page: Page) => page.getByTestId("stage-selected");
const ready = (page: Page) => expect(stage(page)).toHaveAttribute("data-stage-frames", "ready");
const box = (page: Page) =>
  page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().snapshot.theme?.dialogue?.box ?? {});
const step = (page: Page, type: string) => page.evaluate((type) => {
  const state = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
  return state.snapshot.project.scenes[state.sceneId].steps.find((item: any) => item.type === type);
}, type);
const select = (page: Page, id: string) =>
  page.evaluate((id) => (window as unknown as Win).__VN_EDITOR_STORE__.getState().setVisualSelectedId(id), id);

/** A scene with a character, an insert and a line; nothing left to undo. */
async function open(page: Page, lang: Lang = "en") {
  await page.addInitScript((value) => localStorage.setItem("vn-editor-locale", value), lang);
  await page.goto("/");
  await page.getByRole("button", { name: TEXT[lang].open }).click();
  await page.waitForFunction(() => Boolean((window as unknown as Win).__VN_EDITOR_STORE__?.getState().sceneId));
  await page.evaluate(() => {
    const { sceneId, mutateProject } = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    mutateProject((project: any) => {
      const scene = project.scenes[sceneId];
      return { ...project, scenes: { ...project.scenes, [sceneId]: { ...scene, steps: [
        ...scene.steps.filter((item: any) => item.type === "background").slice(0, 1),
        { type: "show", id: "enter", character: "anna", expression: "neutral", position: "center" },
        { type: "insert_show", id: "note", insert: "note", asset: "assets/images/theme_panel.png", position: { x: 0.2, y: 0.3 }, width: 0.2, style: "default", z: 0 },
        { type: "line", id: "one", speaker: "anna", text: "One" },
      ] } } };
    });
  });
  await page.getByTestId("moment-0").click();
  await expect(stage(page)).toHaveAttribute("data-stage-mode", "live", { timeout: 30_000 });
  await expect(stage(page)).toHaveAttribute("data-pictures", "ready");
  await expect(page.getByTestId("preview-frame")).toHaveAttribute("data-still-settled", "1");
  await expect(itemOf(page, "insert")).toBeAttached();
}

const itemOf = (page: Page, part: string) => page.locator(`[data-stage-item*="${part}"]`).first();
const middle = async (page: Page, part: string) => {
  const at = (await itemOf(page, part).boundingBox())!;
  return { x: at.x + at.width / 2, y: at.y + at.height / 2 };
};

/** Two drags one after another, `pause` ms between them. */
async function twoDrags(page: Page, at: { x: number; y: number }, first: [number, number], second: [number, number], pause: number) {
  await page.keyboard.down("Alt");
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + first[0] / 2, at.y + first[1] / 2);
  await page.mouse.move(at.x + first[0], at.y + first[1]);
  await page.mouse.up();
  if (pause > 0) await page.waitForTimeout(pause);
  await page.mouse.down();
  await page.mouse.move(at.x + first[0] + second[0] / 2, at.y + first[1] + second[1] / 2);
  await page.mouse.move(at.x + first[0] + second[0], at.y + first[1] + second[1]);
  await page.mouse.up();
  await page.keyboard.up("Alt");
  await ready(page);
}
const scaleOf = async (page: Page) => 1280 / (await stage(page).boundingBox())!.width;
const undo = (page: Page) => page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().undo());

for (const lang of ["en", "ru"] as Lang[]) {
  for (const pause of [0, 60, 150, 400, 700]) {
    test(`${lang}: a second drag of the dialogue box after ${pause} ms counts from the new place or does not start`, async ({ page }) => {
      await open(page, lang);
      await select(page, "game.dialogue.box");
      const from = (await handle(page).boundingBox())!;
      const scale = await scaleOf(page);
      const at = { x: from.x + from.width / 2, y: from.y + from.height * 0.6 };
      // Where one drag alone leaves it.
      await twoDrags(page, at, [0, -40], [0, 0], 0);
      const one = (await box(page)).positioning.offset.y;
      await undo(page);
      await expect.poll(async () => (await box(page)).positioning ?? null).toBeNull();
      await ready(page);
      await twoDrags(page, at, [0, -40], [0, -20], pause);
      const moved = ((await box(page)).positioning.offset.y - one) / scale;
      const whole = Math.abs(moved + 20) <= 1.5;
      expect(whole || Math.abs(moved) <= 1.5, `moved on by ${moved}`).toBe(true);
      if (pause >= 400) expect(whole, `moved on by ${moved}`).toBe(true);
      // One drag is one undo step.
      await undo(page);
      if (whole) {
        expect((await box(page)).positioning.offset.y).toBe(one);
        await undo(page);
      }
      expect((await box(page)).positioning).toBeUndefined();
    });
  }

  test(`${lang}: until the player has the edit the stage takes no press, and a long wait is explained`, async ({ page }) => {
    await open(page, lang);
    await select(page, "game.dialogue.box");
    await expect(handle(page)).toBeVisible();
    await page.evaluate(() => {
      const real = (window as any).__vnMockValidateSwap;
      let let_ = () => {};
      const gate = new Promise<void>((resolve) => { let_ = resolve; });
      (window as any).__letSwap = let_;
      (window as any).__vnMockValidateSwap = async (...parts: unknown[]) => { await gate; return real(...parts); };
    });
    const from = (await handle(page).boundingBox())!;
    const at = { x: from.x + from.width / 2, y: from.y + from.height * 0.6 };
    await page.keyboard.down("Alt");
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x, at.y - 40, { steps: 3 });
    await page.mouse.up();
    const first = await box(page);
    await expect(stage(page)).toHaveAttribute("data-stage-frames", "waiting");
    await expect(stage(page)).toHaveCSS("cursor", "progress");
    await expect(handle(page)).toHaveCount(0);
    await expect(page.locator(".visual-resize-handle")).toHaveCount(0);
    await expect(outline(page)).toHaveCSS("opacity", "0.7");
    await expect(outline(page)).toHaveCSS("border-top-style", "dashed");
    await expect(page.getByTestId("stage-updating")).toHaveText(TEXT[lang].updating);

    // A press now moves and selects nothing, on the box or on the character,
    // also when it ends after the wait.
    await page.mouse.down();
    await page.mouse.move(at.x, at.y - 60, { steps: 3 });
    await page.mouse.up();
    const anna = await middle(page, "sprite.anna");
    await page.mouse.click(anna.x, anna.y - 60);
    expect(await box(page)).toEqual(first);
    await expect(outline(page)).toHaveAttribute("data-stage-id", "game.dialogue.box");
    await page.mouse.move(at.x, at.y - 40);
    await page.mouse.down();
    await page.evaluate(() => (window as any).__letSwap());
    await ready(page);
    await page.mouse.up();
    expect(await box(page)).toEqual(first);
    await expect(outline(page)).toHaveAttribute("data-stage-id", "game.dialogue.box");
    await expect(outline(page)).toHaveCSS("opacity", "1");
    await expect(outline(page)).toHaveCSS("border-top-style", "solid");
    await expect(page.getByTestId("stage-updating")).toHaveCount(0);
    // The frame lies on the box again and can be taken.
    expect(Math.abs((await handle(page).boundingBox())!.y - (from.y - 40))).toBeLessThan(1.5);
    await page.keyboard.up("Alt");
  });
}

for (const pause of [0, 60, 150, 400, 700]) {
  test(`a second drag of an insert and of a character after ${pause} ms counts from the new place`, async ({ page }) => {
    await open(page);
    const width = (await stage(page).boundingBox())!.width, height = (await stage(page).boundingBox())!.height;
    await twoDrags(page, await middle(page, "insert"), [30, 40], [15, 20], pause);
    const note = (await step(page, "insert_show")).position;
    expect(Math.abs((note.x - 0.2) * width - 45)).toBeLessThan(1);
    expect(Math.abs((note.y - 0.3) * height - 60)).toBeLessThan(1);
    // Two drags, two undo steps.
    await undo(page);
    expect(Math.abs(((await step(page, "insert_show")).position.x - 0.2) * width - 30)).toBeLessThan(1);
    await undo(page);
    expect((await step(page, "insert_show")).position).toEqual({ x: 0.2, y: 0.3 });

    await expect(page.getByTestId("preview-frame")).toHaveAttribute("data-still-settled", "1");
    const anna = await middle(page, "sprite.anna");
    await twoDrags(page, { x: anna.x, y: anna.y - 60 }, [60, 0], [30, 0], pause);
    const place = (await step(page, "show")).position;
    expect(Math.abs((place.x - 0.5) * width - 90)).toBeLessThan(1.5);
  });
}

test("a click on an insert right after its drag leaves no drag behind", async ({ page }) => {
  await open(page);
  const at = await middle(page, "insert");
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 30, at.y + 40, { steps: 3 });
  await page.mouse.up();
  await page.mouse.down();
  await page.mouse.up();
  await expect(stage(page)).not.toHaveClass(/dragging/);
});

test("arrow keys pressed on the dialogue box's frame all move it", async ({ page }) => {
  await open(page);
  await select(page, "game.dialogue.box");
  await handle(page).focus();
  await page.keyboard.press("ArrowUp");
  const one = (await box(page)).positioning.offset.y;
  for (let n = 0; n < 4; n += 1) await page.keyboard.press("ArrowUp");
  await ready(page);
  const five = (await box(page)).positioning.offset.y;
  expect(one - five).toBeGreaterThan(3);
  await page.keyboard.press("ArrowUp");
  expect((await box(page)).positioning.offset.y).toBeLessThan(five);
});
