import { expect, test, type Page, type Locator } from "@playwright/test";

async function openGame(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  const overlay = page.getByTestId("visual-overlay");
  await expect(overlay).toHaveAttribute("data-visual-supported", "1");
  await page.getByLabel("Screen", { exact: true }).selectOption("game");
  await expect(overlay).toHaveAttribute("data-visual-supported", "1");
  const box = await overlay.boundingBox();
  if (!box) throw new Error("overlay has no box");
  await page.mouse.click(box.x + box.width * 0.95, box.y + box.height * 0.8);
  await expect(page.getByTestId("visual-popover")).toBeVisible();
  return overlay;
}

function theme(page: Page) {
  return page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { snapshot: { theme: Record<string, any> } } } }).__VN_EDITOR_STORE__;
    return store.getState().snapshot.theme;
  });
}

test("inspector: selecting the dialogue box, changing and undoing a main setting", async ({ page }) => {
  await openGame(page);
  const inspector = page.getByTestId("v2-inspector");
  await expect(inspector).toBeVisible();
  await expect(inspector).toHaveAttribute("data-owner", "game.dialogue.box");
  await expect(inspector).toContainText("Changes every scene");
  const width = inspector.getByTestId("inspector-setting-dialogue.box.layout.width");
  await expect(width).toBeVisible();
  const input = width.locator('input[type="number"]').first();
  const original = (await theme(page)).dialogue?.box?.layout?.width ?? null;
  await input.fill("640");
  await input.press("Tab");
  await expect.poll(async () => (await theme(page)).dialogue.box.layout.width).toBe(640);
  await expect(width).toHaveClass(/changed/);
  await page.getByTestId("history-undo").click();
  await expect.poll(async () => (await theme(page)).dialogue?.box?.layout?.width ?? null).toBe(original);
});

test("all settings opens beside the stage with every listed setting and search", async ({ page }) => {
  await openGame(page);
  await page.getByTestId("open-all-settings").click();
  const panel = page.getByTestId("v2-all-settings");
  await expect(panel).toBeVisible();
  const box = await panel.boundingBox();
  expect(box?.width ?? 0).toBeGreaterThan(320);
  const search = page.getByTestId("all-settings-search");
  await search.fill("margin");
  const margin = page.getByTestId("all-setting-dialogue.box.padding.left");
  await expect(margin).toBeVisible();
  await expect(margin.locator(".v2-all-owner")).toContainText("Dialogue window");
  await search.fill("see-through");
  await expect(panel.locator(".v2-setting-row").first()).toBeVisible();
  await search.fill("zzzz-no-such-setting");
  await expect(page.getByTestId("all-settings-empty")).toBeVisible();
});

test("show it with switches the in-game state from the strip", async ({ page }) => {
  await openGame(page);
  const withBox = page.getByTestId("show-it-with");
  await expect(withBox).toContainText("Show it with");
  await page.getByTestId("show-with-choice").click();
  await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("data-preview-state", "choice");
  await page.getByTestId("show-with-end").click();
  await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("data-preview-state", "end");
});

test("add element has no unsupported rows and styles try-on still previews without writing", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await expect(page.getByTestId("palette-unsupported")).toHaveCount(0);
  await expect(page.getByTestId("add-element-palette")).not.toContainText("Not supported yet");
  await page.getByRole("button", { name: "Styles", exact: true }).click();
  const frame = page.locator('iframe[title="player-preview"]');
  await expect(frame).toHaveAttribute("data-preview-ready", "1");
  const before = await frame.getAttribute("src");
  await page.getByTestId("style-card-paper").locator("button.style-card-main").hover();
  await expect.poll(() => frame.getAttribute("src")).not.toBe(before);
  await page.mouse.move(5, 5);
  await expect.poll(async () => (await theme(page)).dialogue?.box?.color ?? null).not.toBe("#00ff00");
});


async function expectNotClipped(labels: Locator) {
  const bad = await labels.evaluateAll((nodes) =>
    nodes
      .filter((node) => {
        const el = node as HTMLElement;
        const style = getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden" || el.getClientRects().length === 0) return false;
        return el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;
      })
      .map((node) => (node as HTMLElement).textContent),
  );
  expect(bad).toEqual([]);
}

test("ru: inspector, All settings and search at 1280×720 have no clipped labels", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await openGame(page);
  await page.getByTestId("language-switch").selectOption("ru");
  const inspector = page.getByTestId("v2-inspector");
  await expect(inspector).toContainText("Окно диалога");
  await expect(inspector).toContainText("Меняет все сцены");
  const width = inspector.getByTestId("inspector-setting-dialogue.box.layout.width");
  await expect(width).toBeVisible();
  await expectNotClipped(inspector.locator(".v2-row-label > span, .v2-panel-head h3, .v2-scope-note"));
  const input = width.locator('input[type="number"]').first();
  await input.fill("600");
  await input.press("Tab");
  await expect.poll(async () => (await theme(page)).dialogue?.box?.layout?.width).toBe(600);

  await page.getByTestId("open-all-settings").click();
  const panel = page.getByTestId("v2-all-settings");
  await expect(panel).toContainText("Все настройки");
  const search = page.getByTestId("all-settings-search");
  await search.fill("отступ");
  await expect(panel.locator(".v2-setting-row").first()).toBeVisible();
  await search.fill("поля");
  const margin = page.getByTestId("all-setting-dialogue.box.padding.left");
  await expect(margin).toBeVisible();
  await expect(margin.locator(".v2-all-owner")).toContainText("Окно диалога");
  await search.fill("прозрачность");
  await expect(panel.locator(".v2-setting-row").first()).toBeVisible();
  await expectNotClipped(panel.locator(".v2-row-label > span, .v2-setting-hint, .v2-all-owner, .v2-panel-head h3, .v2-scope-note"));
  const box = await panel.boundingBox();
  expect(box?.width ?? 0).toBeGreaterThan(320);
  // The strip labels stay inside their cards in Russian at 1280×720.
  await expectNotClipped(page.locator(".v2-strip-card b"));
});

test("Inspector and All settings edit the same theme field through one undo history", async ({ page }) => {
  await openGame(page);
  const initial = (await theme(page)).dialogue?.box?.layout?.width ?? null;
  const inspectorInput = page.getByTestId("inspector-setting-dialogue.box.layout.width").locator('input[type="number"]').first();
  await inspectorInput.fill("620");
  await inspectorInput.press("Tab");
  await expect.poll(async () => (await theme(page)).dialogue?.box?.layout?.width).toBe(620);
  await page.getByTestId("open-all-settings").click();
  await page.getByTestId("all-settings-search").fill("width");
  const allInput = page.getByTestId("all-setting-dialogue.box.layout.width").locator('input[type="number"]').first();
  await expect(allInput).toBeVisible();
  await allInput.fill("700");
  await allInput.press("Tab");
  await expect.poll(async () => (await theme(page)).dialogue?.box?.layout?.width).toBe(700);
  await page.getByTestId("history-undo").click();
  await expect.poll(async () => (await theme(page)).dialogue?.box?.layout?.width).toBe(620);
  await page.getByTestId("history-undo").click();
  await expect.poll(async () => (await theme(page)).dialogue?.box?.layout?.width ?? null).toBe(initial);
});

test("All settings and the old Content form edit the same screens.json field through one undo history", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.getByRole("button", { name: "Content", exact: true }).click();
  const screens = () =>
    page.evaluate(() => {
      const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { snapshot: { screens: any } } } }).__VN_EDITOR_STORE__;
      return store.getState().snapshot.screens;
    });
  const initial = (await screens())?.help?.[0]?.rows?.[0]?.action;
  const oldInput = page.locator('[data-screens-field="help[0].rows[0]"]').getByLabel("Action");
  await expect(oldInput).toBeVisible();
  await oldInput.fill("Old content view");
  await expect.poll(async () => (await screens())?.help?.[0]?.rows?.[0]?.action).toBe("Old content view");
  await page.getByRole("button", { name: "Design", exact: true }).click();
  await page.getByTestId("open-all-settings").click();
  await page.getByTestId("all-settings-search").fill("What it does");
  const allRow = page.locator('[data-testid="all-setting-help[].rows[].action"]');
  await expect(allRow).toBeVisible();
  const allInput = allRow.locator("input").first();
  await allInput.fill("All settings view");
  await allInput.press("Tab");
  await expect.poll(async () => (await screens())?.help?.[0]?.rows?.[0]?.action).toBe("All settings view");
  await page.getByTestId("history-undo").click();
  await expect.poll(async () => (await screens())?.help?.[0]?.rows?.[0]?.action).toBe("Old content view");
  await page.getByTestId("history-undo").click();
  await expect.poll(async () => (await screens())?.help?.[0]?.rows?.[0]?.action).toBe(initial);
});

test("All settings hover lights the matching element on the stage", async ({ page }) => {
  await openGame(page);
  await page.getByTestId("open-all-settings").click();
  const row = page.getByTestId("all-setting-dialogue.box.layout.width");
  await expect(row).toBeVisible();
  await row.hover();
  await expect(page.getByTestId("visual-outline-reverse")).toHaveAttribute("data-visual-element-id", "game.dialogue.box");
  await page.mouse.move(5, 5);
  await expect(page.getByTestId("visual-outline-reverse")).toHaveCount(0);
});

test("Try on a style previews stage and strip, Use this style is one undo and keeps positions", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  const initialTheme = await theme(page);
  const positionsOf = (value: Record<string, any>) =>
    JSON.stringify({
      titleButtonPosition: value.title?.button_position,
      dialogueNameOffset: value.dialogue?.name?.offset,
      splashPosition: value.splash?.position,
    });
  const positionsBefore = positionsOf(initialTheme);
  await page.getByRole("button", { name: "Styles", exact: true }).click();
  const frame = page.locator('iframe[title="player-preview"]');
  await expect(frame).toHaveAttribute("data-preview-ready", "1");
  const stripCard = page.getByTestId("strip-card-game");
  await expect(stripCard).toBeVisible();
  const stripBefore = await stripCard.evaluate((el) => getComputedStyle(el).backgroundColor);
  const beforeSrc = await frame.getAttribute("src");
  await page.getByTestId("style-card-paper").locator("button.style-card-main").hover();
  await expect.poll(() => frame.getAttribute("src")).not.toBe(beforeSrc);
  await expect.poll(() => stripCard.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(stripBefore);
  await expect(stripCard).toHaveAttribute("data-style-preview", "1");
  await expect.poll(async () => await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { dirty: boolean } } }).__VN_EDITOR_STORE__;
    return store.getState().dirty;
  })).toBe(false);
  await page.mouse.move(5, 5);
  await page.getByTestId("style-card-paper").locator("button.style-card-main").click();
  await expect(page.getByTestId("style-apply")).toBeEnabled();
  await page.getByTestId("style-apply").click();
  await expect(page.getByTestId("style-status")).toContainText("Style applied");
  const appliedTheme = await theme(page);
  expect(positionsOf(appliedTheme)).toBe(positionsBefore);
  expect(appliedTheme.dialogue.box.color).toBe("#fffaf0");
  await page.getByTestId("history-undo").click();
  const undone = await theme(page);
  expect(undone.dialogue?.box?.color).toBe(initialTheme.dialogue?.box?.color);
  expect(positionsOf(undone)).toBe(positionsBefore);
  await expect(stripCard).toHaveAttribute("data-style-preview", "0");
});

test("R3 QA leftovers: add element not cut, labels do not split, Name colour wide, neutral overlay chrome", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  const palette = page.getByTestId("add-element-palette");
  await expect(palette).toBeVisible();
  const cut = await palette.evaluate((el) => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1);
  expect(cut).toBe(false);
  const splitWords = await page.locator(".theme-forms .theme-field > span, .theme-forms .design-setting > span").evaluateAll((nodes) => {
    const bad: string[] = [];
    for (const node of nodes) {
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      let textNode: Node | null;
      while ((textNode = walker.nextNode())) {
        const text = (textNode.textContent ?? "").trim();
        if (!text || !/^[A-Za-zА-Яа-яЁё-]+$/.test(text) || text.length < 3) continue;
        const range = document.createRange();
        range.selectNodeContents(textNode);
        if (range.getClientRects().length > 1) bad.push(text);
      }
    }
    return bad;
  });
  expect(splitWords).toEqual([]);

  await page.getByRole("button", { name: "Characters", exact: true }).click();
  const firstCharacter = page.locator(".character-list button.scene").first();
  if (await firstCharacter.count()) await firstCharacter.click();
  const colour = page.getByLabel("Name colour", { exact: true });
  await expect(colour).toBeVisible();
  const colourBox = await colour.boundingBox();
  expect(colourBox?.width ?? 0).toBeGreaterThanOrEqual(40);
  expect(colourBox?.height ?? 0).toBeGreaterThanOrEqual(24);

  await page.getByRole("button", { name: "Screens", exact: true }).click();
  const overlay = page.getByTestId("visual-overlay");
  await expect(overlay).toHaveAttribute("data-visual-supported", "1");
  await page.getByLabel("Screen", { exact: true }).selectOption("game");
  await expect(overlay).toHaveAttribute("data-visual-supported", "1");
  const box = await overlay.boundingBox();
  if (!box) throw new Error("overlay has no box");
  await page.mouse.click(box.x + box.width * 0.95, box.y + box.height * 0.8);
  await expect(page.getByTestId("visual-outline-selected")).toBeVisible();
  const tagColors = await page.getByTestId("visual-outline-selected-label").evaluate((el) => {
    const style = getComputedStyle(el);
    return { bg: style.backgroundColor, fg: style.color };
  });
  expect(tagColors.bg).toBe("rgb(23, 23, 24)");
  const reset = page.getByTestId("visual-reset-position");
  await expect(reset).toBeVisible();
  const resetColors = await reset.evaluate((el) => {
    const style = getComputedStyle(el);
    return { bg: style.backgroundColor, fg: style.color };
  });
  expect(resetColors.bg).toBe("rgb(23, 23, 24)");
  expect(resetColors.fg).toBe("rgb(255, 255, 255)");
});
