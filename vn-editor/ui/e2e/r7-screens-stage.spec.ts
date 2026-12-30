import { expect, test, type Page, type Locator } from "@playwright/test";
import { editInPreview } from "./preview";

async function openGame(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  const overlay = page.getByTestId("visual-overlay");
  await expect(overlay).toHaveAttribute("data-visual-supported", "1");
  await page.getByTestId("strip-card-game").click();
  await expect(overlay).toHaveAttribute("data-visual-supported", "1");
  const box = await overlay.boundingBox();
  if (!box) throw new Error("overlay has no box");
  await page.mouse.click(box.x + box.width * 0.95, box.y + box.height * 0.8);
  await expect(page.getByTestId("v2-inspector")).toBeVisible();
  await page.waitForTimeout(450);
  if (await page.getByTestId("visual-popover-close").count()) {
    await page.getByTestId("visual-popover-close").click();
    await expect(page.getByTestId("visual-popover")).toHaveCount(0);
  }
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
  await expect(inspector).toContainText("In-game, every scene");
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
  const margin = panel.locator('[data-setting-path="dialogue.box.padding"]').first();
  await expect(margin).toBeVisible();
  await expect(margin.locator("xpath=ancestor::*[contains(@class,'v2-all-row')]//span[contains(@class,'v2-all-owner')]")).toContainText("Dialogue box");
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
  // A tried style is swapped into the same player (#5viqyvy3).
  const before = await frame.getAttribute("src");
  const swaps = Number(await frame.getAttribute("data-preview-swaps"));
  await page.getByTestId("style-card-paper").locator("button.style-card-main").hover();
  await expect.poll(async () => Number(await frame.getAttribute("data-preview-swaps"))).toBeGreaterThan(swaps);
  expect(await frame.getAttribute("src")).toBe(before);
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
  await expect(inspector).toContainText("В игре, в каждой сцене");
  const choose = inspector.locator(".asset-picker-value .small").first();
  await expect(choose).toBeVisible();
  await expect(choose).toHaveText("Выбрать…");
  const chooseBox = await choose.boundingBox();
  expect(chooseBox?.width ?? 0).toBeGreaterThanOrEqual(72);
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
  const margin = panel.locator('[data-setting-path="dialogue.box.padding"]').first();
  await expect(margin).toBeVisible();
  await expect(margin.locator("xpath=ancestor::*[contains(@class,'v2-all-row')]//span[contains(@class,'v2-all-owner')]")).toContainText("Окно диалога");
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

test("Try on a style previews the stage, Use this style is one undo and keeps positions", async ({ page }) => {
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
  const beforeSrc = await frame.getAttribute("src");
  // The demo's title has its own picture: a style keeps it (#cy9e4fyb) and
  // brings its own look, here the title buttons in the style's colour.
  const stage = page.frameLocator('iframe[title="player-preview"]').locator("#still-stage");
  const buttonBg = () => stage.locator('[data-mock-title-button="new_game"]').evaluate((el) => getComputedStyle(el).backgroundColor);
  const titlePicture = () => stage.locator('[data-mock-el="title.background"]').evaluate((el) => getComputedStyle(el).backgroundImage);
  const beforeButton = await buttonBg();
  expect(await titlePicture()).toContain("bg_rooftop.png");
  await page.getByTestId("style-card-paper").locator("button.style-card-main").hover();
  await expect.poll(buttonBg).not.toBe(beforeButton);
  await expect.poll(buttonBg).toBe("rgb(245, 235, 216)");
  expect(await titlePicture()).toContain("bg_rooftop.png");
  // Swapped into the same player, not loaded anew (#5viqyvy3).
  expect(await frame.getAttribute("src")).toBe(beforeSrc);
  await expect.poll(async () => await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { dirty: boolean } } }).__VN_EDITOR_STORE__;
    return store.getState().dirty;
  })).toBe(false);
  await page.mouse.move(5, 5);
  await page.getByTestId("style-card-paper").locator("button.style-card-main").click();
  await expect(page.getByTestId("style-tryon-bar")).toBeVisible();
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
});

test("A1: scalar inset/place settings in All settings write numbers, not strings", async ({ page }) => {
  await openGame(page);
  await page.getByTestId("open-all-settings").click();
  const search = page.getByTestId("all-settings-search");
  await search.fill("title.button_position");
  const placeRow = page.locator('[data-testid="all-setting-title.button_position.x"]');
  await expect(placeRow).toBeVisible();
  const xs = placeRow.locator('input[type="number"]');
  await xs.nth(0).fill("60");
  await xs.nth(0).press("Tab");
  await expect.poll(async () => {
    const ps = await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().snapshot.theme.title.button_position);
    return [ps?.x, ps?.y];
  }).toEqual([0.6, 0.62]);
  await search.fill("choices.position.x");
  const posRow = page.locator('[data-testid="all-setting-choices.position.x"]');
  await expect(posRow).toBeVisible();
  const input = posRow.locator('input').first();
  await input.fill("60");
  await input.press("Tab");
  await expect.poll(async () => (await theme(page)).choices?.position?.x).toBe(0.6);
  await search.fill("Space inside, left");
  const padRow = page.getByTestId("all-setting-dialogue.box.padding.left");
  await expect(padRow).toBeVisible();
  const padInput = padRow.locator('input[type="number"]').first();
  await padInput.fill("44");
  await padInput.press("Tab");
  await expect.poll(async () => (await theme(page)).dialogue?.box?.padding?.left).toBe(44);
  const errors = await page.evaluate(() => {
    const store = (window as any).__VN_EDITOR_STORE__.getState();
    return store.issues?.filter((issue: any) => issue.severity === "error").length ?? 0;
  });
  expect(errors).toBe(0);
});

test("A2/A3: joined place keeps its other axis; one slider drag is one undo step", async ({ page }) => {
  await openGame(page);
  const inspector = page.getByTestId("v2-inspector");
  const height = inspector.getByTestId("inspector-setting-dialogue.box.layout.height");
  const slider = height.locator('input[type="range"]').first();
  const effectiveHeight = async () => (await theme(page)).dialogue?.box?.layout?.height ?? 250;
  const before = await effectiveHeight();
  const box = await slider.boundingBox();
  if (!box) throw new Error("no slider box");
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2);
  await page.mouse.down();
  for (const value of [700, 1100, 1510]) {
    await slider.evaluate((el, next) => {
      const input = el as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, String(next));
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }, value);
    await page.waitForTimeout(40);
  }
  await page.mouse.up();
  await expect.poll(effectiveHeight).toBe(1510);
  await page.getByTestId("history-undo").click();
  await expect.poll(effectiveHeight).toBe(before);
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
  // Labels are checked on the v2 rows (All settings for the title buttons,
  // which has the longest labels on this screen), not on the old forms.
  await page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { setVisualSelectedId(id: string): void } } }).__VN_EDITOR_STORE__.getState().setVisualSelectedId("title.buttons"));
  await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", "title.buttons");
  await page.getByTestId("open-all-settings").click();
  await expect(page.getByTestId("v2-all-settings")).toBeVisible();
  const labels = page.locator(".v2-all-settings .v2-row-label > span");
  expect(await labels.count()).toBeGreaterThan(10);
  const splitWords = await labels.evaluateAll((nodes) => {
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

  await page.locator(".rail").getByRole("button", { name: "Library", exact: true }).click();
  const colour = page.getByLabel("Name colour", { exact: true });
  await expect(colour).toBeVisible();
  const colourBox = await colour.boundingBox();
  expect(colourBox?.width ?? 0).toBeGreaterThanOrEqual(40);
  expect(colourBox?.height ?? 0).toBeGreaterThanOrEqual(24);

  await page.locator(".rail").getByRole("button", { name: "Screens", exact: true }).click();
  const overlay = page.getByTestId("visual-overlay");
  await expect(overlay).toHaveAttribute("data-visual-supported", "1");
  await page.getByTestId("strip-card-game").click();
  await expect(overlay).toHaveAttribute("data-visual-supported", "1");
  const box = await overlay.boundingBox();
  if (!box) throw new Error("overlay has no box");
  await page.mouse.click(box.x + box.width * 0.95, box.y + box.height * 0.8);
  await expect(page.getByTestId("visual-outline-selected")).toBeVisible();
  await page.waitForTimeout(400);
  if (await page.getByTestId("visual-popover-close").count()) await page.getByTestId("visual-popover-close").click();
  const tagColors = await page.getByTestId("visual-outline-selected-label").evaluate((el) => {
    const style = getComputedStyle(el);
    return { bg: style.backgroundColor, fg: style.color };
  });
  expect(tagColors.bg).toBe("rgb(36, 24, 46)");
  const reset = page.getByTestId("visual-reset-position");
  // Reset is offered only once the element was moved (#6ht9abd8).
  await expect(reset).toHaveCount(0);
  await page.keyboard.press("ArrowRight");
  await expect(reset).toBeVisible();
  const resetColors = await reset.evaluate((el) => {
    const style = getComputedStyle(el);
    return { bg: style.backgroundColor, fg: style.color };
  });
  // Violet: it changes every scene.
  expect(resetColors.bg).toBe("rgb(59, 36, 80)");
  expect(resetColors.fg).toBe("rgb(240, 217, 255)");
});


test("designer round 1: labels, Auto, font popup, search owner and padding hover", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().setVisualSelectedId("title.buttons"));
  const inspector = page.getByTestId("v2-inspector");
  await expect(inspector).toHaveAttribute("data-owner", "title.buttons");
  await expect(inspector.locator(".v2-panel-head h3")).toHaveText("Title buttons");
  await expect(inspector).toContainText("Colour when pointed at");
  await expect(inspector.getByTestId("inspector-setting-title.button.normal.border")).toContainText("Border");

  await openGame(page);
  const widthRow = page.getByTestId("inspector-setting-dialogue.box.layout.width");
  await expect(widthRow.locator('input[type="number"]')).toHaveAttribute("placeholder", "Auto");
  await page.getByTestId("inspector-setting-dialogue.text.font").getByTestId("font-picker-button").click();
  const fontMenu = page.getByTestId("font-picker");
  await expect(fontMenu).toBeVisible();
  const menuBox = await fontMenu.boundingBox();
  const panelBox = await page.getByTestId("v2-panel").boundingBox();
  expect((menuBox?.x ?? 0) + (menuBox?.width ?? 0)).toBeLessThanOrEqual((panelBox?.x ?? 0) + 1);
  await expect(fontMenu.locator('[data-font-option="dialogue"]')).toBeVisible();
  await expect(fontMenu.locator('[data-font-option="name"]')).toBeVisible();
  await expect(fontMenu.locator('[data-font-option="name"] .v2-font-check')).toHaveText("All letters available");
  const sampleFonts = await fontMenu.locator(".v2-font-sample").evaluateAll((nodes) => nodes.map((n) => getComputedStyle(n).fontFamily));
  expect(new Set(sampleFonts).size).toBeGreaterThan(1);
  await fontMenu.locator('[data-font-option="name"]').click();
  await expect(fontMenu).toHaveCount(0);
  await expect.poll(async () => (await theme(page)).dialogue?.text?.font).toBe("name");

  await page.getByTestId("open-all-settings").click();
  const panel = page.getByTestId("v2-all-settings");
  const paddingRow = panel.locator('[data-setting-path="dialogue.box.padding"]').first();
  await expect(paddingRow).toBeVisible();
  await paddingRow.hover();
  await expect(page.getByTestId("visual-outline-reverse")).toHaveAttribute("data-visual-element-id", "game.dialogue.box");
  const search = page.getByTestId("all-settings-search");
  await search.fill("Space inside");
  await expect(panel.locator(".v2-scope-note")).toHaveCount(0);
  await expect(panel.locator(".v2-all-owner").first()).toContainText("Dialogue box");
  await search.fill("margin");
  await expect(panel.locator(".v2-all-owner").first()).toContainText("Dialogue box");

  const resetSvg = page.locator(".v2-all-settings .v2-reset:not([hidden]) svg").first();
  await expect(resetSvg).toBeVisible();
  const resetBox = await resetSvg.boundingBox();
  expect(resetBox?.width ?? 0).toBeGreaterThan(10);
  const panelBoxNow = await page.getByTestId("v2-panel").boundingBox();
  const hintBox = await page.locator(".v2-all-foot .v2-hint-line").boundingBox();
  expect(Math.abs((hintBox!.y + hintBox!.height) - (panelBoxNow!.y + panelBoxNow!.height))).toBeLessThanOrEqual(2);
});

test("all nine anchor points write schema values, validate and show the selected point violet", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.evaluate(() => {
    const store = (window as any).__VN_EDITOR_STORE__;
    const state = store.getState();
    const theme = state.snapshot.theme;
    state.updateTheme({
      ...theme,
      title: { ...theme.title, decorations: [{ image: null, color: "#ff0000", anchor: "center", position: { x: 0.5, y: 0.5 }, width: 150, height: 120, opacity: 1, layer: "front" }] },
    });
    state.setVisualSelectedId("title.decoration.0");
  });
  const inspector = page.getByTestId("v2-inspector");
  await expect(inspector).toHaveAttribute("data-owner", "title.decoration.0");
  const anchorRow = inspector.locator('[data-setting-path="title.decorations[].anchor"]');
  const buttons = anchorRow.locator(".v2-pad button");
  await expect(buttons).toHaveCount(9);
  const expected = ["top_left", "top_center", "top_right", "center_left", "center", "center_right", "bottom_left", "bottom_center", "bottom_right"];
  for (let index = 0; index < expected.length; index += 1) {
    await buttons.nth(index).click();
    await expect.poll(async () => (await theme(page)).title?.decorations?.[0]?.anchor).toBe(expected[index]);
    await expect(buttons.nth(index)).toHaveAttribute("aria-pressed", "true");
    const bg = await buttons.nth(index).evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(bg).toBe("rgb(219, 160, 255)");
    await page.waitForTimeout(350);
    await expect(page.locator(".status")).toContainText("0 problems");
  }
  await buttons.nth(1).click();
  await expect.poll(async () => (await theme(page)).title?.decorations?.[0]?.anchor).toBe("top_center");
  const panelBox = await page.getByTestId("v2-panel").boundingBox();
  const hintBox = await page.locator(".v2-inspector-foot .v2-hint-line").boundingBox();
  expect(Math.abs((hintBox!.y + hintBox!.height) - (panelBox!.y + panelBox!.height))).toBeLessThanOrEqual(2);
  const resetSvg = page.locator(".v2-inspector .v2-reset:not([hidden]) svg").first();
  await expect(resetSvg).toBeVisible();
  expect((await resetSvg.boundingBox())?.width ?? 0).toBeGreaterThan(10);
});


test("two decorations: clicking the second opens its inspector and two edits in a row keep it", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  const overlay = page.getByTestId("visual-overlay");
  await expect(overlay).toHaveAttribute("data-visual-supported", "1");
  await editInPreview(page, () => page.evaluate(() => {
    const store = (window as any).__VN_EDITOR_STORE__;
    const state = store.getState();
    const theme = state.snapshot.theme;
    const make = (x: number, y: number, color: string, width: number) => ({
      image: null, color, anchor: "top_left", position: { x, y }, width, height: 120, opacity: 1, layer: "front",
    });
    state.updateTheme({ ...theme, title: { ...theme.title, decorations: [make(0.2, 0.2, "#ff0000", 100), make(0.6, 0.2, "#00ff00", 150)] } });
  }));
  const box = await overlay.boundingBox();
  if (!box) throw new Error("no overlay");
  const x = box.x + box.width * (0.6 + 150 / 1280 / 2);
  const y = box.y + box.height * (0.2 + 120 / 720 / 2);
  await page.mouse.move(x, y);
  await expect(page.getByTestId("visual-outline-hover")).toHaveAttribute("data-visual-element-id", "title.decoration.1");
  await page.mouse.click(x, y);
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "title.decoration.1");
  const inspector = page.getByTestId("v2-inspector");
  await expect(inspector).toHaveAttribute("data-owner", "title.decoration.1");
  const frame = page.locator('iframe[title="player-preview"]');
  const waitPreviewRefresh = async (previous: string | null) => {
    await expect.poll(() => frame.getAttribute("src")).not.toBe(previous);
    await expect(frame).toHaveAttribute("data-preview-ready", "1");
  };
  const width = inspector.locator('[data-setting-path="title.decorations[].width"]');
  const widthInput = width.locator('input[type="number"]').first();
  const src0 = await frame.getAttribute("src");
  await widthInput.fill("220");
  await widthInput.press("Tab");
  await expect.poll(async () => (await theme(page)).title?.decorations?.[1]?.width).toBe(220);
  await waitPreviewRefresh(src0);
  await expect(inspector).toHaveAttribute("data-owner", "title.decoration.1");
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "title.decoration.1");

  // Second edit right after the preview refresh: selection must survive and only the second decoration changes.
  const height = inspector.locator('[data-setting-path="title.decorations[].height"]');
  const heightInput = height.locator('input[type="number"]').first();
  const src1 = await frame.getAttribute("src");
  await heightInput.fill("170");
  await heightInput.press("Tab");
  await expect.poll(async () => (await theme(page)).title?.decorations?.[1]?.height).toBe(170);
  await waitPreviewRefresh(src1);
  await expect(inspector).toHaveAttribute("data-owner", "title.decoration.1");
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "title.decoration.1");
  await expect.poll(async () => {
    const decos = (await theme(page)).title?.decorations;
    return [decos?.[0]?.width, decos?.[0]?.height, decos?.[1]?.width, decos?.[1]?.height];
  }).toEqual([100, 120, 220, 170]);
});
test("Reset the game's look lives in All settings and asks before discarding the look", async ({ page }) => {
  await openGame(page);
  await page.getByTestId("open-all-settings").click();
  const reset = page.getByTestId("reset-all-theme");
  await expect(reset).toBeVisible();
  await expect(reset).toContainText("Reset the game's look");
  await reset.click();
  await expect(page.getByTestId("confirm-dialog")).toContainText("Reset the look of the whole game?");
  await page.getByTestId("confirm-cancel").click();
  await expect(page.getByTestId("confirm-dialog")).toHaveCount(0);
  await expect.poll(async () => (await theme(page)).dialogue?.box?.color).toBe("#2a1420");
  await reset.click();
  await page.getByTestId("confirm-accept").click();
  await expect.poll(async () => (await theme(page)).dialogue?.box?.color).not.toBe("#2a1420");
});


test("Scenes: step preview chrome never overlaps moment cards or where-next buttons at 1440 and 1280", async ({ page }) => {
  for (const [width, height] of [[1440, 900], [1280, 720]] as const) {
    for (const lang of ["en", "ru"] as const) {
      await page.setViewportSize({ width, height });
      await page.goto("/");
      await page.evaluate(() => localStorage.clear());
      await page.goto("/");
      await page.getByRole("button", { name: "Open demo project" }).click();
      await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
      if (lang === "ru") await page.getByTestId("language-switch").selectOption("ru");
      await expect(page.locator('[data-testid="moment-strip"]')).toBeVisible();
      await expect(page.locator(".step-preview-head")).toBeVisible();
      const overlaps = await page.evaluate(() => {
        const box = (el: Element) => el.getBoundingClientRect();
        const hit = (a: DOMRect, b: DOMRect) => a.width > 0 && a.height > 0 && b.width > 0 && b.height > 0 && a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
        const previews = [...document.querySelectorAll(".step-preview-head, .step-preview-aspects")].map((el) => ({ name: el.className, rect: box(el) }));
        const targets = [...document.querySelectorAll(".v2-moment-card, .v2-new-moment, .v2-next")].map((el) => ({ name: (el as HTMLElement).dataset.testid || el.className, rect: box(el) }));
        const bad: string[] = [];
        for (const p of previews) for (const t of targets) if (hit(p.rect, t.rect)) bad.push(`${p.name} × ${t.name}`);
        return bad;
      });
      expect(overlaps, `${width}x${height} ${lang}`).toEqual([]);
    }
  }
});

/** Where the In-game state row sits relative to the strip and the cards. */
const stateRowLayout = (page: Page) =>
  page.evaluate(() => {
    const box = (el: Element) => el.getBoundingClientRect();
    const rowEl = document.querySelector('[data-testid="show-it-with"]')!;
    const strip = box(document.querySelector('[data-testid="v2-strip"]')!);
    const hit = (a: DOMRect, b: DOMRect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    const items = [...rowEl.children].map((el) => ({ name: el.textContent, rect: box(el) }));
    const others = [...document.querySelectorAll(".v2-strip-cards .v2-strip-card, .theme-preview > .row button")].map((el) => ({ name: el.textContent, rect: box(el) }));
    const stage = box(document.querySelector(".v2-stage")!);
    const buttons = [...rowEl.querySelectorAll("button")].map(box);
    return {
      buttons: buttons.length,
      lines: new Set(buttons.map((rect) => Math.round(rect.top))).size,
      rowBottom: box(rowEl).bottom,
      statusTop: box(document.querySelector(".statusbar, .status-bar, footer")!).top,
      cardsGap: box(rowEl).top - box(document.querySelector(".v2-strip-cards .v2-strip-card")!).bottom,
      header: box(document.querySelector(".v2-strip-cards .v2-strip-card")!).top - strip.top,
      outside: items.filter(({ rect }) => rect.left < strip.left || rect.right > strip.right || rect.top < strip.top || rect.bottom > strip.bottom).map(({ name }) => name),
      overlaps: items.flatMap((a) => others.filter((b) => hit(a.rect, b.rect)).map((b) => `${a.name} × ${b.name}`)),
      scrolls: rowEl.scrollWidth - rowEl.clientWidth,
      stage: [Math.round(stage.width), Math.round(stage.height)],
    };
  });

async function openScreens(page: Page, width: number, height: number, lang: "en" | "ru") {
  await page.setViewportSize({ width, height });
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  if (lang === "ru") await page.getByTestId("language-switch").selectOption("ru");
  await page.locator(".rail").getByRole("button", { name: lang === "ru" ? "Экраны" : "Screens", exact: true }).click();
}

async function clickEveryState(page: Page) {
  for (const state of ["choice", "end", "no_quicksave", "empty_backlog", "nothing_to_skip", "toast", "normal"]) {
    const button = page.getByTestId(`show-with-${state}`);
    await button.click();
    await expect(button, state).toHaveClass(/active/);
  }
}

test("Screens: every In-game state button is visible above the status bar and clickable at 1440 and 1280", async ({ page }) => {
  const stageSize = { 1440: [1076, 605], 1280: [956, 538] } as const;
  for (const [width, height] of [[1440, 900], [1280, 720]] as const) {
    for (const lang of ["en", "ru"] as const) {
      const at = `${width}x${height} ${lang}`;
      await openScreens(page, width, height, lang);
      const cardTop = async () => (await page.getByTestId("strip-card-game").boundingBox())?.y;
      await expect(page.getByTestId("show-it-with")).toHaveCount(0);
      const before = await cardTop();
      await page.getByTestId("strip-card-game").click();
      await expect(page.getByTestId("show-it-with")).toBeVisible();
      expect(await cardTop(), `${at}: cards do not jump`).toBe(before);

      const layout = await stateRowLayout(page);
      expect(layout.buttons, at).toBe(7);
      expect(layout.lines, at).toBe(1);
      expect(layout.rowBottom, at).toBeLessThanOrEqual(layout.statusTop);
      expect(layout.cardsGap, at).toBeGreaterThanOrEqual(4);
      expect(layout.header, `${at}: no empty strip above the cards`).toBeLessThanOrEqual(10);
      expect(layout.outside, at).toEqual([]);
      expect(layout.overlaps, at).toEqual([]);
      expect(layout.scrolls, at).toBeLessThanOrEqual(0);
      expect(layout.stage, at).toEqual([...stageSize[width]]);
      await clickEveryState(page);
    }
  }
});

test("Screens: In-game state buttons stay inside the strip with All settings open at 1280 ru", async ({ page }) => {
  await openScreens(page, 1280, 720, "ru");
  await page.getByTestId("strip-card-game").click();
  await page.getByRole("button", { name: "Все настройки…" }).click();
  await expect(page.locator(".v2-all-settings")).toBeVisible();
  const layout = await stateRowLayout(page);
  expect(layout.buttons).toBe(7);
  expect(layout.rowBottom).toBeLessThanOrEqual(layout.statusTop);
  expect(layout.cardsGap).toBeGreaterThanOrEqual(4);
  expect(layout.outside).toEqual([]);
  expect(layout.overlaps).toEqual([]);
  expect(layout.scrolls).toBeLessThanOrEqual(0);
  await clickEveryState(page);
});
