import { expect, test, type Page } from "@playwright/test";
import { editInPreview } from "./preview";
import { selectStepByText } from "./v2";

async function openThemePreview(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  const overlay = page.getByTestId("visual-overlay");
  await expect(overlay).toBeVisible();
  await expect(overlay).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
  return overlay;
}

async function pointOn(overlay: ReturnType<Page["getByTestId"]>, fx: number, fy: number) {
  const box = await overlay.boundingBox();
  if (!box) throw new Error("visual overlay has no box");
  return { x: box.x + box.width * fx, y: box.y + box.height * fy };
}

test("title preview: hover, select, form highlight, reverse highlight and Esc", async ({ page }) => {
  const overlay = await openThemePreview(page);

  const background = await pointOn(overlay, 0.05, 0.9);
  await page.mouse.move(background.x, background.y);
  const hover = page.getByTestId("visual-outline-hover");
  await expect(hover).toHaveAttribute("data-visual-element-id", "title.background");
  await expect(page.getByTestId("visual-outline-hover-label")).toHaveText("Background");

  await page.mouse.click(background.x, background.y);
  const selected = page.getByTestId("visual-outline-selected");
  await expect(selected).toHaveAttribute("data-visual-element-id", "title.background");
  await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", "title.background");
  await expect(page.getByTestId("inspector-setting-title.background")).toBeVisible();
  const history = await page.evaluate(() => {
    const state = (window as unknown as {
      __VN_EDITOR_STORE__: { getState: () => { dirty: boolean; canUndo: boolean } };
    }).__VN_EDITOR_STORE__.getState();
    return { dirty: state.dirty, canUndo: state.canUndo };
  });
  expect(history).toEqual({ dirty: false, canUndo: false });

  await page.mouse.move(background.x, background.y);
  await page.getByTestId("inspector-setting-title.background_color").locator("input,button,select").first().focus();
  const reverse = page.getByTestId("visual-outline-reverse");
  await expect(reverse).toHaveAttribute("data-visual-element-id", "title.background");
  await expect(page.getByTestId("visual-outline-reverse-label")).toHaveText("Background");

  await overlay.focus();
  await page.keyboard.press("Escape");
  await expect(selected).toHaveCount(0);
  await expect(page.getByTestId("visual-outline-hover")).toHaveCount(0);

  await overlay.focus();
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("visual-outline-hover")).toHaveAttribute(
    "data-visual-element-id",
    "title.background",
  );
  // Tab follows the query's stacking order: the divider line sits above the
  // background and below the logo, title and subtitle. The demo has no logo,
  // so (as in the player) the title text comes next.
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("visual-outline-hover")).toHaveAttribute(
    "data-visual-element-id",
    "title.divider",
  );
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("visual-outline-hover")).toHaveAttribute(
    "data-visual-element-id",
    "title.title",
  );
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute(
    "data-visual-element-id",
    "title.title",
  );
});

test("game preview: dialogue box selection and reverse lookup", async ({ page }) => {
  const overlay = await openThemePreview(page);
  await page.getByTestId("strip-card-game").click();
  await expect(overlay).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });

  const point = await pointOn(overlay, 0.95, 0.8);
  await page.mouse.move(point.x, point.y);
  await expect(page.getByTestId("visual-outline-hover")).toHaveAttribute(
    "data-visual-element-id",
    "game.dialogue.box",
  );
  await expect(page.getByTestId("visual-outline-hover-label")).toHaveText("Dialogue box");
  await page.mouse.click(point.x, point.y);
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute(
    "data-visual-element-id",
    "game.dialogue.box",
  );
  await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", "game.dialogue.box");
  await expect(page.getByTestId("inspector-setting-dialogue.box.color")).toBeVisible();

  await page.getByTestId("inspector-setting-dialogue.box.color").locator("input,button,select").first().focus();
  await expect(page.getByTestId("visual-outline-reverse")).toHaveAttribute(
    "data-visual-element-id",
    "game.dialogue.box",
  );
});

test("settings preview: heading selection and reverse lookup", async ({ page }) => {
  const overlay = await openThemePreview(page);
  await page.getByTestId("strip-card-settings").click();
  await expect(overlay).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });

  const point = await pointOn(overlay, 0.5, 0.08);
  await page.mouse.move(point.x, point.y);
  await expect(page.getByTestId("visual-outline-hover")).toHaveAttribute(
    "data-visual-element-id",
    "menus.heading",
  );
  await page.mouse.click(point.x, point.y);
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute(
    "data-visual-element-id",
    "menus.heading",
  );
  await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", "menus.heading");
  await expect(page.getByTestId("inspector-setting-menus.heading.color")).toBeVisible();

  await page.getByTestId("inspector-setting-menus.heading.color").locator("input,button,select").first().focus();
  await expect(page.getByTestId("visual-outline-reverse")).toHaveAttribute(
    "data-visual-element-id",
    "menus.heading",
  );
});

test("a scene's stage: the dialogue box opens its settings beside the stage", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  const stage = page.getByTestId("story-stage");
  await expect(page.locator('[data-stage-item="game.dialogue.box"]')).toBeAttached({ timeout: 15_000 });
  const point = await pointOn(stage, 0.95, 0.8);
  await page.mouse.move(point.x, point.y);
  await expect(page.getByTestId("stage-hover")).toHaveAttribute("data-stage-id", "game.dialogue.box");
  await page.mouse.click(point.x, point.y);
  await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", "game.dialogue.box");
  await expect(stage).toBeVisible();
});

async function openChoiceOnStage(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: /Talking with Anna/ }).click();
  await selectStepByText(page, /2 answers/);
  const stage = page.getByTestId("story-stage");
  await expect(page.locator('[data-stage-item="game.choices"]')).toBeAttached({ timeout: 15_000 });
  // Between the two answers: a click on an answer's words types it (R6).
  const point = await pointOn(stage, 0.5, 0.47);
  await page.mouse.move(point.x, point.y);
  await expect(page.getByTestId("stage-hover")).toHaveAttribute("data-stage-id", "game.choices");
  await expect(page.getByTestId("stage-hover")).toHaveText("Choices, in every scene");
  await page.mouse.click(point.x, point.y);
  await expect(page.getByTestId("stage-selected")).toHaveAttribute("data-stage-id", "game.choices");
  return stage;
}

test("a scene's stage: hover and click select the choices block", async ({ page }) => {
  await openChoiceOnStage(page);
  await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", "game.choices");
});

test("drag, nudge and reset write theme positioning as one undo step", async ({ page }) => {
  const overlay = await openThemePreview(page);
  await page.getByTestId("strip-card-game").click();
  await expect(overlay).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
  const point = await pointOn(overlay, 0.95, 0.8);
  await page.mouse.click(point.x, point.y);
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "game.dialogue.box");
  const drag = page.getByTestId("visual-drag-move");
  const box = await drag.boundingBox();
  if (!box) throw new Error("no drag box");
  const store = () =>
    page.evaluate(() => {
      const state = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
      return { theme: state.snapshot.theme, canUndo: state.canUndo };
    });
  const before = await store();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5 - 30, box.y + box.height * 0.5 - 20, { steps: 5 });
  await page.mouse.up();
  const dragged = await store();
  const offset = dragged.theme.dialogue.box.positioning.offset;
  expect(dragged.canUndo).toBe(true);
  await page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState().undo());
  expect((await store()).theme.dialogue.box.positioning ?? null).toEqual(before.theme.dialogue.box.positioning ?? null);
  await page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState().redo());
  await overlay.focus();
  await page.keyboard.press("ArrowRight");
  expect((await store()).theme.dialogue.box.positioning.offset.x).toBeCloseTo(offset.x + 1, 1);
  await page.getByTestId("visual-reset-position").click();
  expect((await store()).theme.dialogue.box.positioning ?? null).toBeNull();
});

test("choice drag writes choices.position and one undo restores it", async ({ page }) => {
  await openChoiceOnStage(page);
  const drag = page.getByTestId("visual-drag-move");
  const box = await drag.boundingBox();
  if (!box) throw new Error("no choice drag box");
  const getPos = () =>
    page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState().snapshot.theme.choices?.position ?? { x: 0.5, y: 0.5 });
  const before = await getPos();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5 + 28, box.y + box.height * 0.5 - 22, { steps: 4 });
  await page.mouse.up();
  expect((await getPos()).x).not.toBeCloseTo(before.x, 2);
  await page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState().undo());
  expect(await getPos()).toEqual(before);
});

test("drag shows a live draft frame before drop", async ({ page }) => {
  const overlay = await openThemePreview(page);
  await page.getByTestId("strip-card-game").click();
  await expect(overlay).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
  const point = await pointOn(overlay, 0.95, 0.8);
  await page.mouse.click(point.x, point.y);
  const drag = page.getByTestId("visual-drag-move");
  await expect(drag).toBeVisible();
  const before = await drag.boundingBox();
  if (!before) throw new Error("no drag box");
  await page.mouse.move(before.x + before.width * 0.5, before.y + before.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width * 0.5 - 40, before.y + before.height * 0.5 - 30, { steps: 4 });
  const during = await drag.boundingBox();
  if (!during) throw new Error("no draft box");
  expect(Math.abs(during.x - before.x)).toBeGreaterThan(5);
  expect(Math.abs(during.y - before.y)).toBeGreaterThan(5);
  await page.mouse.up();
});

test("arrows outside overlay and Esc during drag keep the theme and selection", async ({ page }) => {
  const overlay = await openThemePreview(page);
  await page.getByTestId("strip-card-game").click();
  await expect(overlay).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
  const point = await pointOn(overlay, 0.95, 0.8);
  await page.mouse.move(point.x, point.y);
  await expect(page.getByTestId("visual-outline-hover")).toHaveAttribute("data-visual-element-id", "game.dialogue.box");
  await page.mouse.click(point.x, point.y);
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "game.dialogue.box");
  const drag = page.getByTestId("visual-drag-move");
  await expect(drag).toBeVisible();
  const position = () =>
    page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState().snapshot.theme.dialogue.box.positioning ?? null);
  await page.getByRole("button", { name: "Scenes", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  expect(await position()).toBeNull();

  const box = await drag.boundingBox();
  if (!box) throw new Error("no drag box");
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5 + 20, box.y + box.height * 0.5 - 20, { steps: 3 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect(await position()).toBeNull();
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "game.dialogue.box");
});

test("drop refreshes the preview and swallows the release click", async ({ page }) => {
  const overlay = await openThemePreview(page);
  await page.getByTestId("strip-card-game").click();
  await expect(overlay).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
  const player = page.frameLocator('iframe[title="player-preview"]');
  const buttonBox = (await player.locator('[data-mock-quick-button="auto"]').boundingBox())!;
  await page.mouse.move(buttonBox.x + buttonBox.width * 0.5, buttonBox.y + buttonBox.height * 0.5);
  await page.mouse.click(buttonBox.x + buttonBox.width * 0.5, buttonBox.y + buttonBox.height * 0.5);
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "game.quick.button.auto");
  await page.getByTestId("visual-parent-label").click();
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "game.quick.inline");
  await expectOverlayChromeSeparated(page, "game.quick.inline");
  const drag = page.getByTestId("visual-drag-move");
  const before = await drag.boundingBox();
  if (!before) throw new Error("no quickbar box");
  const release = await pointOn(overlay, 0.9, 0.4);
  const frame = page.locator('iframe[title="player-preview"]');
  const srcBefore = await frame.getAttribute("src");
  await page.mouse.move(before.x + before.width * 0.5, before.y + before.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(release.x, release.y, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "game.quick.inline");
  await expect(frame).not.toHaveAttribute("src", srcBefore ?? "");
  await expect(frame).toHaveAttribute("data-preview-ready", "1");
  const theme = await page.evaluate(() =>
    (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState().snapshot.theme.quick_bar.positioning ?? null,
  );
  expect(theme).toBeTruthy();
});


test("frame and second drag follow refreshed hit rect after a drop", async ({ page }) => {
  const overlay = await openThemePreview(page);
  await page.getByTestId("strip-card-game").click();
  await expect(overlay).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
  const point = await pointOn(overlay, 0.95, 0.8);
  await page.mouse.click(point.x, point.y);
  const drag = page.getByTestId("visual-drag-move");
  await expect(drag).toBeVisible();
  const before = await drag.boundingBox();
  const frame = page.locator('iframe[title="player-preview"]');
  const frameBox = await frame.boundingBox();
  const overlayBox = await overlay.boundingBox();
  if (!before || !frameBox || !overlayBox) throw new Error("missing boxes");
  const position = () =>
    page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState().snapshot.theme.dialogue.box.positioning);
  const dragBy = async (dx: number, dy: number) => {
    const box = await drag.boundingBox();
    if (!box) throw new Error("no drag box");
    await page.keyboard.down("Alt");
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.5 + dx, box.y + box.height * 0.5 + dy, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.up("Alt");
  };
  const firstSrc = await frame.getAttribute("src");
  await dragBy(8, -16);
  await expect(frame).not.toHaveAttribute("src", firstSrc ?? "");
  const expectedShift = 8 * (overlayBox.width / frameBox.width);
  await expect
    .poll(async () => {
      const box = await drag.boundingBox();
      return box ? Math.abs(box.x - (before.x + expectedShift)) : 999;
    })
    .toBeLessThan(3);
  const first = await position();
  const secondSrc = await frame.getAttribute("src");
  await dragBy(8, -16);
  await expect(frame).not.toHaveAttribute("src", secondSrc ?? "");
  await expect.poll(async () => (await position())?.offset.x ?? 0).toBeGreaterThan(first.offset.x * 1.5);
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    store.undo();
    store.undo();
  });
  await expect.poll(async () => (await position()) ?? null).toBeNull();
});

test("title subtitle selection stays visible while the form is highlighted", async ({ page }) => {
  await openThemePreview(page);
  const point = await textPoint(page, "title.subtitle");
  await page.mouse.move(point.x, point.y);
  await expect(page.getByTestId("visual-outline-hover")).toHaveAttribute(
    "data-visual-element-id",
    "title.subtitle",
  );
  await page.mouse.click(point.x, point.y);
  const selected = page.getByTestId("visual-outline-selected");
  await expect(selected).toHaveAttribute("data-visual-element-id", "title.subtitle");
  await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", "title.subtitle");
  await expect(page.locator('.v2-inspector [data-setting-path^="title.subtitle_text"]').first()).toBeVisible();
  await expect(selected).toHaveAttribute("data-visual-element-id", "title.subtitle");
  await expect(selected).toBeVisible();
});

function noOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
) {
  return !(a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y);
}

// «Reset position» shows only once the element was moved (#6ht9abd8); when it
// is there, the selection's label, the button and the move-only note stay apart.
async function expectOverlayChromeSeparated(page: Page, id: string) {
  const label = await page.getByTestId("visual-outline-selected-label").boundingBox();
  if (!label) throw new Error(`missing label for ${id}`);
  const resetLocator = page.getByTestId("visual-reset-position");
  const reset = (await resetLocator.count()) > 0 ? await resetLocator.boundingBox() : null;
  if (reset) expect(noOverlap(label, reset), `${id} label/reset overlap`).toBe(true);
  const moveOnlyLocator = page.getByTestId("visual-move-only");
  const moveOnly = (await moveOnlyLocator.count()) > 0 ? await moveOnlyLocator.boundingBox() : null;
  if (moveOnly) {
    expect(noOverlap(label, moveOnly), `${id} label/move-only overlap`).toBe(true);
    if (reset) expect(noOverlap(reset, moveOnly), `${id} reset/move-only overlap`).toBe(true);
  }
}

/** The middle of a title text the mock draws (its frame is the drawn letters). */
async function textPoint(page: Page, id: string) {
  const text = page.frameLocator('iframe[title="player-preview"]').locator(`[data-mock-text="${id}"]`);
  await expect(text).toBeVisible();
  const box = (await text.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test("C follow-up: title logo, title and subtitle drag/nudge write positioning; label and Reset do not overlap", async ({ page }) => {
  const overlay = await openThemePreview(page);
  const themePath = (path: string) =>
    page.evaluate((key) => {
      const theme = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState().snapshot.theme;
      return key.split(".").reduce((value, part) => value?.[part], theme) ?? null;
    }, path);
  const undo = () =>
    page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState().undo());
  // The logo last: like the player, the preview draws (and reports) a logo
  // only when the theme has one, in the title's place (#bsjj28mu).
  const cases = [
    { id: "title.title", path: "title.title_positioning" },
    { id: "title.subtitle", path: "title.subtitle_positioning" },
    { id: "title.logo", path: "title.logo_positioning" },
  ] as const;
  for (const item of cases) {
    if (item.id === "title.logo") {
      await editInPreview(page, () => page.evaluate(() => {
        const state = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
        state.updateTheme({ ...state.snapshot.theme, title: { ...state.snapshot.theme.title, logo: "assets/images/theme_panel.png" } });
      }));
      await expect(page.frameLocator('iframe[title="player-preview"]').locator('[data-mock-text="title.logo"]')).toBeVisible();
      await expect(page.frameLocator('iframe[title="player-preview"]').locator('[data-mock-text="title.title"]')).toHaveCount(0);
    }
    await expect(overlay).toHaveAttribute("data-visual-player", "ready");
    const point = await textPoint(page, item.id);
    await page.mouse.move(point.x, point.y);
    await page.mouse.click(point.x, point.y);
    await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", item.id);
    // At its usual place there is nothing to reset.
    await expect(page.getByTestId("visual-reset-position")).toHaveCount(0);
    await expectOverlayChromeSeparated(page, item.id);

    const drag = page.getByTestId("visual-drag-move");
    const box = await drag.boundingBox();
    if (!box) throw new Error(`no drag box for ${item.id}`);
    await page.keyboard.down("Alt");
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.5 + 20, box.y + box.height * 0.5 - 12, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.up("Alt");
    await expect.poll(async () => await themePath(item.path)).toBeTruthy();
    // Moved: Reset is offered, apart from the label.
    await expect(page.getByTestId("visual-reset-position")).toBeVisible();
    await expectOverlayChromeSeparated(page, item.id);
    await undo();
    await expect.poll(async () => await themePath(item.path)).toBeNull();
    await expect(overlay).toHaveAttribute("data-visual-player", "ready");

    await overlay.focus();
    await page.keyboard.press("ArrowRight");
    await expect.poll(async () => (await themePath(item.path))?.offset?.x ?? 0).toBeCloseTo(1, 1);
    await undo();
    await expect.poll(async () => await themePath(item.path)).toBeNull();
    await overlay.focus();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("visual-outline-selected")).toHaveCount(0);
  }
});

test("C follow-up: save grid drag, nudge and reset write save_slots.grid_positioning", async ({ page }) => {
  const overlay = await openThemePreview(page);
  await page.getByTestId("strip-card-save").click();
  await expect(overlay).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
  const point = await pointOn(overlay, 0.5, 0.6);
  await page.mouse.click(point.x, point.y);
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "save.slots");
  await expect(page.getByTestId("visual-reset-position")).toHaveCount(0);
  await expectOverlayChromeSeparated(page, "save.slots");
  const position = () =>
    page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState().snapshot.theme.save_slots?.grid_positioning ?? null);
  const drag = page.getByTestId("visual-drag-move");
  const box = await drag.boundingBox();
  if (!box) throw new Error("no save grid drag box");
  await page.keyboard.down("Alt");
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5 + 18, box.y + box.height * 0.5 - 12, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up("Alt");
  await expect.poll(async () => await position()).toBeTruthy();
  await page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState().undo());
  await expect.poll(async () => await position()).toBeNull();
  await expect(overlay).toHaveAttribute("data-visual-player", "ready");
  await overlay.focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await position())?.offset?.x ?? 0).toBeCloseTo(1, 1);
  await expectOverlayChromeSeparated(page, "save.slots");
  await page.getByTestId("visual-reset-position").click();
  await expect.poll(async () => await position()).toBeNull();
  await expect(page.getByTestId("visual-reset-position")).toHaveCount(0);
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "save.slots");
});

test("C follow-up: toast label, move-only note and Reset do not overlap on a narrow element", async ({ page }) => {
  const overlay = await openThemePreview(page);
  await page.getByTestId("strip-card-game").click();
  await page.getByTestId("show-with-toast").click();
  await expect(overlay).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
  const point = await pointOn(overlay, 0.5, 0.14);
  await page.mouse.click(point.x, point.y);
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "game.toast");
  await expectOverlayChromeSeparated(page, "game.toast");
  const root = page.getByTestId("visual-drag-root");
  await expect(root).toBeVisible();
  const handles = page.locator('[data-testid^="visual-handle-"]');
  if ((await handles.count()) === 0) await expect(page.getByTestId("visual-move-only")).toBeVisible();
  else await expect(handles.first()).toBeVisible();
});

test("choice selection uses the whole block rect and resize writes valid fractions", async ({ page }) => {
  const overlay = await openChoiceOnStage(page);
  const frame = await page.getByTestId("visual-drag-move").boundingBox();
  const overlayBox = await overlay.boundingBox();
  if (!frame || !overlayBox) throw new Error("no boxes");
  const frameWidth = frame.width;
  expect(frame.width).toBeGreaterThan(overlayBox.width * 0.5);
  const handle = await page.getByTestId("visual-handle-se").boundingBox();
  if (!handle) throw new Error("no handle");
  await page.mouse.move(handle.x + handle.width * 0.5, handle.y + handle.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width * 0.5 + 20, handle.y + handle.height * 0.5 + 10, { steps: 3 });
  await page.mouse.up();
  const values = await page.evaluate(() => {
    const choices = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState().snapshot.theme.choices;
    return { width: choices.width, height: choices.height };
  });
  expect(values.width).toBeGreaterThanOrEqual(0.1);
  expect(values.width).toBeLessThanOrEqual(1);
  expect(values.height).toBeGreaterThanOrEqual(24);
  expect(values.height).toBeLessThanOrEqual(200);
  const afterResize = await page.getByTestId("visual-drag-move").boundingBox();
  expect(afterResize?.width ?? 0).toBeCloseTo(frameWidth, 1);
});

test("small-element resize keeps handles mounted and commits a clamped width", async ({ page }) => {
  const overlay = await openThemePreview(page);
  // A drawn button selects that button; its parent label selects the group.
  const first = (await page.frameLocator('iframe[title="player-preview"]').locator("[data-mock-title-buttons] [data-mock-item]").nth(0).boundingBox())!;
  const point = { x: first.x + first.width / 2, y: first.y + first.height / 2 };
  await page.mouse.move(point.x, point.y);
  await page.mouse.click(point.x, point.y);
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", /^title\.button\./);
  await page.getByTestId("visual-parent-label").click();
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "title.buttons");
  const handle = await page.getByTestId("visual-handle-se").boundingBox();
  if (!handle) throw new Error("no title handle");
  await page.mouse.move(handle.x + handle.width * 0.5, handle.y + handle.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width * 0.5 - 130, handle.y + handle.height * 0.5, { steps: 5 });
  await expect(page.getByTestId("visual-handle-se")).toBeVisible();
  await page.mouse.up();
  const width = await page.evaluate(() =>
    (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState().snapshot.theme.title.button_width,
  );
  expect(width).toBeGreaterThanOrEqual(80);
  expect(width).toBeLessThanOrEqual(2000);
});

test("drawer drag writes side and margin", async ({ page }) => {
  const overlay = await openThemePreview(page);
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    store.updateTheme({ ...store.snapshot.theme, quick_bar: { ...store.snapshot.theme.quick_bar, mode: "drawer" } });
  });
  await page.getByTestId("strip-card-game").click();
  await expect(overlay).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
  const frame = page.locator('iframe[title="player-preview"]');
  await expect(frame).toHaveAttribute("src", /drawer=1/);
  await expect(frame).toHaveAttribute("data-preview-ready", "1");
  // The drawer frame itself, clear of its quick-bar item buttons.
  const point = await pointOn(overlay, 0.97, 0.04);
  await page.mouse.move(point.x, point.y);
  await page.mouse.click(point.x, point.y);
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "game.quick.drawer");
  const store = () => (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
  const drawer = () => page.evaluate(() => {
    const s = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    return s.snapshot.theme.quick_bar.drawer;
  });
  const rawBefore = await drawer();
  const before = rawBefore ?? { side: "right", margin: 0 };
  const drag = page.getByTestId("visual-drag-move");
  const dragBy = async (dx: number) => {
    const box = await drag.boundingBox();
    if (!box) throw new Error("no drawer box");
    await page.keyboard.down("Alt");
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.5 + dx, box.y + box.height * 0.5, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.up("Alt");
  };
  await dragBy(-80);
  const moved = await drawer();
  expect(moved.margin).toBeGreaterThan(before.margin);
  await page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState().undo());
  expect(await drawer() ?? null).toEqual(rawBefore ?? null);
  await page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState().redo());
  const box = await drag.boundingBox();
  const overlayBox = await overlay.boundingBox();
  if (!box || !overlayBox) throw new Error("no boxes");
  const target = await pointOn(overlay, 0.2, 0.5);
  await page.keyboard.down("Alt");
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(target.x, target.y, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up("Alt");
  expect((await drawer()).side).toBe("left");
});
