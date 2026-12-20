import fs from "node:fs";
import { expect, test, type Page } from "@playwright/test";

type StoreState = {
  dirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  snapshot: { theme: Record<string, any> | null } | null;
};

async function openGallery(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await expect(page.getByRole("button", { name: "Design", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Styles", exact: true }).click();
  await expect(page.getByTestId("style-gallery")).toBeVisible();
  await expect(page.getByTestId("style-presets").locator(".style-card")).toHaveCount(6);
  await expect(page.getByTestId("style-card-paper")).toContainText("Paper");
  const frame = page.locator('iframe[title="player-preview"]');
  await expect(frame).toHaveAttribute("data-preview-ready", "1");
  return frame;
}

async function storeState(page: Page): Promise<StoreState> {
  return page.evaluate(() => {
    const store = (window as unknown as {
      __VN_EDITOR_STORE__: { getState: () => StoreState };
    }).__VN_EDITOR_STORE__.getState();
    return {
      dirty: store.dirty,
      canUndo: store.canUndo,
      canRedo: store.canRedo,
      snapshot: { theme: store.snapshot?.theme ?? null },
    };
  });
}

async function clickCard(page: Page, id: string) {
  const card = page.getByTestId(`style-card-${id}`);
  const detail = page.getByTestId("style-detail");
  // A click can land while a live thumbnail/preview swap is redrawing the
  // card (#i5kcujrk): setting the same style again is harmless, so retry the
  // click until the detail shows that style.
  await expect(async () => {
    const current = await detail.evaluateAll((nodes) => nodes[0]?.getAttribute("data-style-id") ?? null);
    if (current !== id) {
      await card.locator("button.style-card-main").click();
    }
    await expect(detail).toHaveAttribute("data-style-id", id, { timeout: 1500 });
  }).toPass({ timeout: 10_000 });
}

async function importFile(page: Page, file: string) {
  const chooserPromise = page.waitForEvent("filechooser");
  await page.getByTestId("style-import").click();
  const chooser = await chooserPromise;
  await chooser.setFiles(file);
}

test("styles: preview then cancel, apply then one undo, and the placement note", async ({ page }) => {
  const frame = await openGallery(page);
  const initial = await storeState(page);

  // Hovering a card previews it live without committing; leaving restores.
  // The style is swapped into the same player (#5viqyvy3), not loaded anew.
  const src = await frame.getAttribute("src");
  const swaps = async () => Number(await frame.getAttribute("data-preview-swaps"));
  const beforeHover = await swaps();
  await page.getByTestId("style-card-warm_ink").locator("button.style-card-main").hover();
  await expect.poll(swaps).toBeGreaterThan(beforeHover);
  await expect.poll(async () => (await storeState(page)).dirty).toBe(false);
  const beforeLeave = await swaps();
  await page.mouse.move(5, 5);
  await expect.poll(swaps).toBeGreaterThan(beforeLeave);
  await expect.poll(async () => (await storeState(page)).canUndo).toBe(false);

  // Selecting a card previews it and Cancel restores the previous theme.
  const beforeSelect = await swaps();
  await clickCard(page, "paper");
  await expect(page.getByTestId("style-detail")).toHaveAttribute("data-style-id", "paper");
  await expect.poll(swaps).toBeGreaterThan(beforeSelect);
  expect(await frame.getAttribute("src")).toBe(src);
  const previewing = await storeState(page);
  expect(previewing.dirty).toBe(false);
  expect(previewing.canUndo).toBe(false);
  expect(previewing.snapshot?.theme?.dialogue?.box?.color).toBe(initial.snapshot?.theme?.dialogue?.box?.color);
  await page.getByTestId("style-cancel").click();
  await expect(page.getByTestId("style-detail")).toHaveCount(0);
  await expect(page.getByTestId("style-status")).toContainText("cancelled");
  const afterCancel = await storeState(page);
  expect(afterCancel.dirty).toBe(false);
  expect(afterCancel.canUndo).toBe(false);

  // Apply merges the preset and commits exactly one undo step.
  await clickCard(page, "paper");
  await expect(page.getByTestId("style-apply")).toBeEnabled();
  await page.getByTestId("style-apply").click();
  await expect(page.getByTestId("style-status")).toContainText("Style applied");
  const applied = await storeState(page);
  expect(applied.dirty).toBe(true);
  expect(applied.canUndo).toBe(true);
  expect(applied.snapshot?.theme?.dialogue?.box?.color).toBe("#fffaf0");
  expect(applied.snapshot?.theme?.title?.background_color).toBe("#e8dcc6");
  expect(applied.snapshot?.theme?.strings).toEqual(initial.snapshot?.theme?.strings);
  await expect(page.getByTestId("style-card-paper")).toHaveAttribute("data-style-applied", "1");
  await expect(page.getByTestId("style-active-badge-paper")).toHaveText("Active");
  await expect(page.getByTestId("style-active")).toContainText("Active style: Paper");
  await page.getByTestId("history-undo").click();
  const undone = await storeState(page);
  expect(undone.snapshot?.theme?.dialogue?.box?.color).toBe(initial.snapshot?.theme?.dialogue?.box?.color);
  expect(undone.canUndo).toBe(false);
  expect(undone.dirty).toBe(false);
  await expect(page.getByTestId("style-card-paper")).toHaveAttribute("data-style-applied", "0");
  await expect(page.getByTestId("style-active")).toHaveText("Custom");

  // A style patch with positioning shows the narrow template-gate note.
  const positioned = testInfoPath("positioned.vnstyle.json", {
    style_version: 1,
    id: "positioned",
    name: "Positioned",
    license: "MIT",
    theme: {
      title: {
        logo_positioning: { anchor: "top_left", offset: { x: 24, y: 16 } },
      },
    },
  });
  await importFile(page, positioned);
  await expect(page.getByTestId("style-status")).toContainText("Style imported");
  await expect(page.getByTestId("style-placement-note")).toContainText("current player templates");
  await page.getByTestId("style-cancel").click();
});

function testInfoPath(name: string, value: unknown): string {
  const path = test.info().outputPath(name);
  fs.writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
  return path;
}

test("styles: save my style, export its file, re-import the same file and apply", async ({ page }, testInfo) => {
  await openGallery(page);
  await clickCard(page, "paper");
  await page.getByTestId("style-apply").click();
  await expect(page.getByTestId("style-status")).toContainText("Style applied");

  // Save my style keeps a look-only style in My styles; Export style… writes its file.
  await page.getByTestId("style-save-open").click();
  const dialog = page.getByRole("dialog", { name: "Save my style…" });
  await expect(dialog).toBeVisible();
  await page.getByTestId("style-save-name").fill("My Night");
  await page.getByTestId("style-save-description").fill("Cozy night");
  await page.getByTestId("style-save-author").fill("Artist");
  await page.getByTestId("style-save-license").selectOption("CC0-1.0");
  await page.getByTestId("style-save-submit").click();
  await expect(page.getByTestId("style-status")).toContainText("“My Night” is in My styles");
  await expect(page.getByTestId("style-my-styles").getByTestId("style-card-my_night")).toContainText("My Night");
  const downloadPromise = page.waitForEvent("download");
  await page.getByTestId("style-export-my_night").click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("my_night.vnstyle.json");
  const savedPath = testInfo.outputPath("my_night.vnstyle.json");
  await download.saveAs(savedPath);
  const savedText = fs.readFileSync(savedPath, "utf8");
  expect(savedText.endsWith("\n")).toBe(true);
  const saved = JSON.parse(savedText);
  expect(saved.style_version).toBe(1);
  expect(saved.theme_version).toBe(4);
  expect(saved.id).toBe("my_night");
  expect(saved.name).toBe("My Night");
  expect(saved.description).toBe("Cozy night");
  expect(saved.author).toBe("Artist");
  expect(saved.license).toBe("CC0-1.0");
  expect(saved!.theme.dialogue.box.color).toBe("#fffaf0");
  expect(saved!.theme.strings).toBeUndefined();
  expect(saved!.theme.theme_version).toBeUndefined();
  await expect(page.getByTestId("style-status")).toContainText("Style saved");
  await expect(page.getByTestId("style-status")).toContainText("my_night.vnstyle.json");

  // Re-import the downloaded file into My styles and apply it after undoing.
  await page.getByTestId("history-undo").click();
  expect((await storeState(page)).snapshot?.theme?.dialogue?.box?.color).not.toBe("#fffaf0");
  await importFile(page, savedPath);
  await expect(page.getByTestId("style-status")).toContainText("Style imported");
  // The same id is already in My styles: the import gets a unique id _2.
  await expect(page.getByTestId("style-detail")).toHaveAttribute("data-style-id", "my_night_2");
  await expect(page.getByTestId("style-my-styles").locator(".style-card")).toHaveCount(2);
  await expect(page.getByTestId("style-card-my_night_2")).toContainText("My Night");
  // Park the pointer outside the gallery: Playwright scrolls the detail into
  // view before clicking Apply, and scrolling with the pointer over a style
  // card would start a hover preview and transiently disable Apply.
  await page.mouse.move(2, 2);
  await expect(page.getByTestId("style-apply")).toBeEnabled();
  await page.getByTestId("style-apply").click();
  await expect(page.getByTestId("style-status")).toContainText("Style applied");
  expect((await storeState(page)).snapshot?.theme?.dialogue?.box?.color).toBe("#fffaf0");
  await page.getByTestId("history-undo").click();
  expect((await storeState(page)).snapshot?.theme?.dialogue?.box?.color).not.toBe("#fffaf0");
});

test("styles: two Russian-named saves and a bundled-id import keep unique cards", async ({ page }, testInfo) => {
  await openGallery(page);

  async function save(name: string, file: string) {
    await page.getByTestId("style-save-open").click();
    await expect(page.getByRole("dialog", { name: "Save my style…" })).toBeVisible();
    await page.getByTestId("style-save-name").fill(name);
    await page.getByTestId("style-save-submit").click();
    await expect(page.getByTestId("style-status")).toContainText(`“${name}” is in My styles`);
    // The style's own file name is what Export style… writes.
    const id = file.replace(".vnstyle.json", "");
    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId(`style-export-${id}`).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe(file);
    await download.saveAs(testInfo.outputPath(file));
  }

  await save("Ночь", "noch.vnstyle.json");
  await expect(page.getByTestId("style-card-noch")).toContainText("Ночь");
  await save("Моя тема", "moya_tema.vnstyle.json");
  await expect(page.getByTestId("style-card-moya_tema")).toContainText("Моя тема");
  await expect(page.getByTestId("style-card-noch")).toContainText("Ночь");
  // Saving the same Russian name again keeps the first card and suffixes _2.
  await save("Ночь", "noch_2.vnstyle.json");
  await expect(page.getByTestId("style-card-noch")).toContainText("Ночь");
  await expect(page.getByTestId("style-card-noch_2")).toContainText("Ночь");
  await expect(page.getByTestId("style-my-styles").locator(".style-card")).toHaveCount(3);

  // Importing a file whose id matches the bundled "paper" gets its own card
  // and keeps its own name (the bundled card stays translated in Russian).
  const clash = testInfoPath("paper_clash.vnstyle.json", {
    style_version: 1,
    id: "paper",
    name: "Paper",
    description: "My paper",
    license: "MIT",
    theme: { dialogue: { box: { color: "#010203" } } },
  });
  await importFile(page, clash);
  await expect(page.getByTestId("style-status")).toContainText("Style imported");
  await expect(page.getByTestId("style-detail")).toHaveAttribute("data-style-id", "paper_2");
  await expect(page.getByTestId("style-presets").getByTestId("style-card-paper")).toContainText("Paper");
  await expect(page.getByTestId("style-my-styles").getByTestId("style-card-paper_2")).toContainText("Paper");
  await expect(page.getByTestId("style-my-styles").locator(".style-card")).toHaveCount(4);
  await expect(page.getByTestId("style-presets").locator(".style-card.active")).toHaveCount(0);
  await page.getByTestId("language-switch").selectOption("ru");
  await expect(page.getByTestId("style-presets").getByTestId("style-card-paper")).toContainText("Бумага");
  await expect(page.getByTestId("style-card-paper_2")).toContainText("Paper");
  await expect(page.getByTestId("style-card-noch")).toContainText("Ночь");
  await expect(page.getByTestId("style-card-moya_tema")).toContainText("Моя тема");
});

test("styles: importing a bad file shows its issues and refuses Apply", async ({ page }) => {
  await openGallery(page);
  const missing = testInfoPath("missing_asset.vnstyle.json", {
    style_version: 1,
    id: "missing_asset",
    name: "Missing asset",
    license: "MIT",
    theme: { dialogue: { box: { image: "assets/images/missing.png" } } },
  });
  await importFile(page, missing);
  await expect(page.getByTestId("style-status")).toContainText("Style imported");
  await expect(page.getByTestId("style-missing-assets")).toContainText("assets/images/missing.png");
  await expect(page.getByTestId("style-issues")).toContainText("theme image or sound is missing");
  await expect(page.getByTestId("style-issues")).not.toContainText("assets/images/missing.png");
  await expect(page.getByTestId("style-apply")).toBeDisabled();

  const forbidden = testInfoPath("forbidden.vnstyle.json", {
    style_version: 1,
    id: "bad",
    name: "Bad",
    license: "MIT",
    theme: { strings: { menu: { new_game: "Start" } } },
  });
  await importFile(page, forbidden);
  await expect(page.getByTestId("style-error")).toContainText("resolution or structure");
  await expect(page.getByTestId("style-error")).not.toContainText("[object Object]");
  await expect(page.getByTestId("style-error").getByTestId("details-fold")).toBeVisible();
  await expect(page.getByTestId("style-error").getByTestId("details-fold")).not.toHaveAttribute("open", "");

  // Russian UI shows translated error strings and preset names.
  await page.getByTestId("language-switch").selectOption("ru");
  await expect(page.getByTestId("style-error")).toContainText("структуру проекта");
  await expect(page.getByTestId("style-card-paper")).toContainText("Бумага");
});

test("styles: Save my style dialog closes with Escape without saving", async ({ page }) => {
  await openGallery(page);
  await page.getByTestId("style-save-open").click();
  await expect(page.getByTestId("style-save-name")).toBeVisible();
  await page.getByTestId("style-save-name").fill("Draft style");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("style-save-name")).toHaveCount(0);
  await expect(page.getByTestId("style-save-open")).toBeFocused();
  await expect(page.getByTestId("style-my-empty")).toBeVisible();
});

test("styles: a file from a newer theme version explains itself and keeps the raw version in Details", async ({ page }) => {
  await openGallery(page);
  const future = testInfoPath("future.vnstyle.json", {
    style_version: 1,
    theme_version: 5,
    id: "future",
    name: "Future",
    license: "MIT",
    theme: {},
  });
  await importFile(page, future);
  const error = page.getByTestId("style-error");
  await expect(error).toContainText("This style was made in a newer VN-Maker. Update VN-Maker to use it.");
  await expect(error.locator("details")).toContainText("theme_version 5");
  await page.getByLabel("Language").selectOption("ru");
  await expect(error).toContainText("Этот стиль сделан в более новой версии VN-Maker. Обновите VN-Maker, чтобы его использовать.");
  await expect(error.locator("details")).toContainText("theme_version 5");
});

test("styles: newer-version Details sits under the message and wraps inside a 260px panel (ru 1280)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await openGallery(page);
  await page.getByLabel("Language").selectOption("ru");
  const future = testInfoPath("future-layout.vnstyle.json", {
    style_version: 1,
    theme_version: 5,
    id: "future-layout",
    name: "Future",
    license: "MIT",
    theme: {},
  });
  await importFile(page, future);
  await page.locator(".style-panel").evaluate((element) => {
    const panel = element as HTMLElement;
    panel.style.width = "260px";
    panel.style.maxWidth = "260px";
  });
  const error = page.getByTestId("style-error");
  await error.locator("summary").click();
  const details = page.getByTestId("details-fold");
  await expect(details).toHaveAttribute("open", "");
  await expect(details).toContainText("theme_version 5");
  const panel = await page.locator(".style-panel").boundingBox();
  const message = await error.locator(".error-notice-message").boundingBox();
  const detailsBox = await details.boundingBox();
  const preBox = await details.locator("pre").boundingBox();
  expect(panel).not.toBeNull();
  expect(message).not.toBeNull();
  expect(detailsBox).not.toBeNull();
  expect(preBox).not.toBeNull();
  expect(panel!.width).toBeLessThanOrEqual(260.5);
  expect(detailsBox!.x).toBeGreaterThanOrEqual(panel!.x - 1);
  expect(detailsBox!.x + detailsBox!.width).toBeLessThanOrEqual(panel!.x + panel!.width + 1);
  expect(preBox!.x + preBox!.width).toBeLessThanOrEqual(panel!.x + panel!.width + 1);
  expect(detailsBox!.y).toBeGreaterThanOrEqual(message!.y + message!.height - 1);
  expect(detailsBox!.x).toBeLessThanOrEqual(message!.x + 1);
  expect(detailsBox!.width).toBeGreaterThanOrEqual(message!.width - 1);
  const overflow = await error.evaluate((element) => {
    const node = element as HTMLElement;
    const detailsNode = node.querySelector("details") as HTMLElement;
    const pre = node.querySelector("pre") as HTMLElement;
    return {
      error: node.scrollWidth - node.clientWidth,
      details: detailsNode.scrollWidth - detailsNode.clientWidth,
      pre: pre.scrollWidth - pre.clientWidth,
      whiteSpace: getComputedStyle(pre).whiteSpace,
      overflowWrap: getComputedStyle(pre).overflowWrap,
    };
  });
  expect(overflow.error).toBeLessThanOrEqual(1);
  expect(overflow.details).toBeLessThanOrEqual(1);
  expect(overflow.pre).toBeLessThanOrEqual(1);
  expect(overflow.whiteSpace).toBe("pre-wrap");
  expect(overflow.overflowWrap).toBe("anywhere");
});
