import { expect, test, type Locator, type Page } from "@playwright/test";

type Step = { id: string; type: string; character?: string; asset?: string; position?: unknown; scale?: number; expression?: string };
type EditorState = {
  sceneId: string;
  visualSelectedId: string | null;
  snapshot: { project: { scenes: Record<string, { steps: Step[] }> }; theme: Record<string, unknown> | null };
  undo(): void;
  canUndo: boolean;
};

async function steps(page: Page): Promise<Step[]> {
  return page.evaluate(() => {
    const state = (window as unknown as { __VN_EDITOR_STORE__: { getState(): EditorState } }).__VN_EDITOR_STORE__.getState();
    return state.snapshot.project.scenes[state.sceneId].steps;
  });
}
const shown = async (page: Page) => (await steps(page)).filter((step) => step.type === "show");

/** A scene with Anna in its first moment, a second moment after it. */
async function openStage(page: Page, { locale = "en", mode = "live", waitForPictures = true } = {}) {
  await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
  await page.goto("/");
  await page.getByRole("button", { name: locale === "ru" ? "Открыть демо-проект" : "Open demo project" }).click();
  await page.waitForFunction(() =>
    Boolean((window as unknown as { __VN_EDITOR_STORE__?: { getState(): EditorState } }).__VN_EDITOR_STORE__?.getState().sceneId),
  );
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState(): EditorState & { mutateProject(f: (p: never) => unknown): void } } }).__VN_EDITOR_STORE__;
    const { sceneId, mutateProject } = store.getState();
    mutateProject((project: never) => {
      const all = project as unknown as EditorState["snapshot"]["project"];
      const backgrounds = all.scenes[sceneId].steps.filter((step) => step.type === "background").slice(0, 1);
      return {
        ...all,
        scenes: {
          ...all.scenes,
          [sceneId]: {
            ...all.scenes[sceneId],
            steps: [
              ...backgrounds,
              { type: "show", id: "enter", character: "anna", expression: "neutral", position: "center" },
              { type: "line", id: "one", speaker: "anna", text: "One" },
              { type: "line", id: "two", speaker: "anna", text: "Two" },
            ],
          },
        },
      };
    });
  });
  const stage = page.getByTestId("story-stage");
  await page.getByTestId("moment-0").click();
  await expect(stage).toHaveAttribute("data-stage-mode", mode, { timeout: 30_000 });
  if (mode === "live") {
    await expect(anna(page)).toBeAttached();
    if (waitForPictures) await expect(stage).toHaveAttribute("data-pictures", "ready");
  }
  return stage;
}
const anna = (page: Page) => page.locator('[data-stage-item="game.sprite.anna"]');

async function rect(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("not on screen");
  return { ...box, feetX: box.x + box.width / 2, feetY: box.y + box.height };
}

/** The stage knows which part of her picture is visible. */
const visibleAnna = (page: Page) => expect(page.getByTestId("story-stage")).toHaveAttribute("data-pictures", "ready");

/** Upper part of Anna: above the dialogue box. */
async function grip(page: Page) {
  const box = await rect(anna(page));
  return { x: box.feetX, y: box.y + box.height * 0.3 };
}

async function drag(page: Page, from: { x: number; y: number }, by: { x: number; y: number }, release = true) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + by.x / 2, from.y + by.y / 2);
  await page.mouse.move(from.x + by.x, from.y + by.y);
  if (release) await page.mouse.up();
}

test("drag a character without selecting first, then undo in one step", async ({ page }) => {
  await openStage(page);
  const before = await rect(anna(page));
  await drag(page, await grip(page), { x: -97, y: -43 }, false);
  await expect(page.getByTestId("stage-selected")).toHaveAttribute("data-stage-id", "game.sprite.anna");
  await expect(page.getByTestId("stage-ghost")).toBeVisible();
  await expect(page.getByTestId("stage-readout")).toContainText("%");
  // The panel already shows where it is going.
  await expect(page.getByLabel("Place X")).not.toHaveValue("50");
  // The game itself follows while the button is down.
  const sprite = page.frameLocator('[data-testid="preview-frame"]').locator('[data-sprite="anna"]');
  // On a slow computer another player may take the stage now: for a moment she
  // is not there to be measured (what it shows then: slow-player.spec.ts).
  await expect.poll(async () => {
    const box = await sprite.boundingBox();
    return box ? box.x + box.width / 2 : Number.POSITIVE_INFINITY;
  }).toBeLessThan(before.feetX - 60);
  expect((await shown(page))[0].position).toBe("center");
  await page.mouse.up();
  const moved = (await shown(page))[0].position as { x: number; y: number };
  expect(moved.x).toBeLessThan(0.45);
  expect(moved.y).toBeLessThan(0.9);
  await expect(page.getByTestId("stage-ghost")).toHaveCount(0);
  await expect.poll(async () => Math.abs((await rect(anna(page))).feetX - (before.feetX - 97))).toBeLessThan(1.5);
  await page.getByTestId("history-undo").click();
  expect((await shown(page))[0].position).toBe("center");
  await expect.poll(async () => Math.abs((await rect(anna(page))).feetX - before.feetX)).toBeLessThan(1);
});

test("snaps to a usual place, Alt turns it off, Esc cancels the drag", async ({ page }) => {
  const stage = await openStage(page);
  const width = (await stage.boundingBox())!.width;
  const toLeft = -0.32 * width + 3;
  await drag(page, await grip(page), { x: toLeft, y: 0 }, false);
  await expect(page.getByTestId("stage-snapped-x")).toBeVisible();
  await page.keyboard.down("Alt");
  await page.mouse.move((await grip(page)).x + toLeft, (await grip(page)).y);
  await page.mouse.move((await grip(page)).x + toLeft, (await grip(page)).y + 1);
  await expect(page.getByTestId("stage-snapped-x")).toHaveCount(0);
  await page.keyboard.up("Alt");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(page.getByTestId("stage-readout")).toHaveCount(0);
  expect((await shown(page))[0].position).toBe("center");
  await drag(page, await grip(page), { x: toLeft, y: 0 });
  expect((await shown(page))[0].position).toBe("left");
});

test("a corner resizes the character and leaves the visible feet where they are", async ({ page }) => {
  await openStage(page);
  await visibleAnna(page);
  const before = await rect(anna(page));
  await anna(page).focus();
  const corner = await rect(page.getByTestId("stage-corner-ne"));
  await drag(page, { x: corner.x + 6, y: corner.y + 6 }, { x: -before.width * 0.15, y: before.height * 0.3 });
  const step = (await shown(page))[0];
  expect(step.scale).toBeGreaterThan(0.6);
  expect(step.scale).toBeLessThan(0.8);
  await expect.poll(async () => (await rect(anna(page))).height / before.height).toBeCloseTo(step.scale!, 1);
  const after = await rect(anna(page));
  expect(Math.abs(after.feetX - before.feetX)).toBeLessThan(1.5);
  expect(Math.abs(after.feetY - before.feetY)).toBeLessThan(1.5);
  await page.getByTestId("stage-usual-place").click();
  expect((await shown(page))[0]).toEqual({ type: "show", id: "enter", character: "anna", expression: "neutral", position: "center" });
});

test("the outline shrinks to the visible character once the picture has loaded", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("vn-mock-slow-pictures", "3000"));
  await openStage(page, { waitForPictures: false });
  const whole = await rect(anna(page));
  await visibleAnna(page);
  expect((await rect(anna(page))).height).toBeLessThan(whole.height);
});

test("keyboard: Tab goes through the stage, arrows nudge by 1 and 10 px, Esc lets go", async ({ page }) => {
  const stage = await openStage(page);
  await stage.focus();
  await page.keyboard.press("Tab");
  await expect(page.locator('[data-stage-item="game.background"]')).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(anna(page)).toBeFocused();
  await expect(anna(page)).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("ArrowRight");
  const one = ((await shown(page))[0].position as { x: number }).x;
  expect(Math.round((one - 0.5) * 1280)).toBe(1);
  await page.keyboard.press("Shift+ArrowUp");
  const ten = ((await shown(page))[0].position as { y: number }).y;
  expect(Math.round((0.92 - ten) * 720)).toBe(10);
  await page.keyboard.press("Shift+Tab");
  await expect(page.locator('[data-stage-item="game.background"]')).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("stage-selected")).toHaveCount(0);
  await page.keyboard.press("Tab");
  expect(await stage.evaluate((node) => node.contains(document.activeElement))).toBe(false);
});

test("clicking the same place again selects the next thing underneath", async ({ page }) => {
  await openStage(page);
  const { x, y } = await grip(page);
  const selected = page.getByTestId("stage-selected");
  await page.mouse.click(x, y);
  await expect(selected).toHaveAttribute("data-stage-id", "game.sprite.anna");
  await expect(selected).toHaveClass(/reach-here/);
  await page.mouse.click(x, y);
  await expect(selected).toHaveAttribute("data-stage-id", "game.background");
  await page.mouse.click(x, y);
  await expect(selected).toHaveAttribute("data-stage-id", "game.sprite.anna");
});

test("the dialogue box is violet, reaches every scene and can be undone from the note", async ({ page }) => {
  const stage = await openStage(page);
  const { width } = await rect(stage);
  const box = await rect(page.locator('[data-stage-item="game.dialogue.box"]'));
  await page.mouse.click(box.x + 6, box.y + box.height - 12);
  const selected = page.getByTestId("stage-selected");
  await expect(selected).toHaveAttribute("data-stage-id", "game.dialogue.box");
  await expect(selected).toHaveClass(/reach-all/);
  await expect(selected).toContainText("every scene");
  await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", "game.dialogue.box");
  // Its settings must not squeeze the stage under the pointer.
  expect((await rect(stage)).width).toBe(width);
  await stage.focus();
  await page.keyboard.press("ArrowUp");
  const note = page.getByTestId("stage-note");
  await expect(note).toBeVisible();
  await note.getByRole("button").click();
  await expect(note).toHaveCount(0);
  await expect(page.getByTestId("history-undo")).toBeEnabled();
});

test("an edit in a later moment leaves earlier moments alone, undo keeps the moment", async ({ page }) => {
  await openStage(page);
  await page.getByTestId("moment-1").click();
  await expect(anna(page)).toBeAttached();
  await drag(page, await grip(page), { x: 120, y: 0 });
  const after = await steps(page);
  expect(after.find((step) => step.id === "enter")!.position).toBe("center");
  const added = after[after.findIndex((step) => step.id === "two") - 1];
  expect(added).toMatchObject({ type: "show", character: "anna", expression: "neutral" });
  await expect(page.getByTestId("moment-col-1").locator("[data-kind=move]")).toHaveText("Анна");
  await page.getByTestId("history-undo").click();
  expect((await steps(page)).map((step) => step.id)).not.toContain(added.id);
  await expect(page.getByTestId("moment-1")).toHaveClass(/active/);
});

test("the panel does everything without dragging", async ({ page }) => {
  await openStage(page);
  await page.getByTestId("stage-now-anna").click();
  const panel = page.getByTestId("stage-inspector");
  await panel.getByRole("radio", { name: "Right" }).click();
  expect((await shown(page))[0].position).toBe("right");
  await panel.getByLabel("Place X").fill("30");
  await panel.getByLabel("Place X").press("Enter");
  expect((await shown(page))[0].position).toEqual({ x: 0.3 });
  const stageBox = (await page.getByTestId("story-stage").boundingBox())!;
  const x = stageBox.x + 0.3 * stageBox.width;
  await expect.poll(async () => Math.abs((await rect(anna(page))).feetX - x)).toBeLessThan(30);
  const before = await rect(anna(page));
  await panel.getByLabel("Size value").fill("150");
  await panel.getByLabel("Size value").press("Enter");
  expect((await shown(page))[0].scale).toBe(1.5);
  await expect.poll(async () => (await rect(anna(page))).height / before.height).toBeCloseTo(1.5, 1);
  expect(Math.abs((await rect(anna(page))).feetX - before.feetX)).toBeLessThan(1.5);
});

async function dragTile(page: Page, tile: Locator, stage: Locator, fx: number, fy: number) {
  await tile.scrollIntoViewIfNeeded();
  const from = await rect(tile);
  const to = (await stage.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(from.x - 30, from.y + 20, { steps: 3 });
  await page.mouse.move(to.x + to.width * fx, to.y + to.height * fy, { steps: 4 });
}

for (const [locale, labels] of Object.entries({
  en: { background: "Change the background from this moment on", sound: "in this moment", characters: "Characters", audio: "Sound" },
  ru: { background: "Сменить фон с этого момента", sound: "в этом моменте", characters: "Персонажи", audio: "Звук" },
})) {
  test(`drop a background, a character and a sound from the shelf (${locale})`, async ({ page }) => {
    const stage = await openStage(page, { locale });
    const shelf = page.getByTestId("stage-shelf");
    const label = page.getByTestId("stage-drop");
    const current = (await steps(page)).find((step) => step.type === "background")!.asset;
    const background = shelf.locator(`[data-shelf-item^="picture:"][data-shelf-item*="/bg_"]:not([data-shelf-item$="${current}"])`).first();
    const asset = (await background.getAttribute("data-shelf-item"))!.slice("picture:".length);
    await dragTile(page, background, stage, 0.5, 0.4);
    await expect(label).toContainText(labels.background);
    await page.mouse.up();
    await expect(label).toHaveCount(0);
    // The label goes at once; the project has the step a little later.
    await expect.poll(async () => (await steps(page)).filter((step) => step.type === "background").map((step) => step.asset)).toEqual([asset]);

    await shelf.getByRole("radio", { name: labels.characters }).click();
    await dragTile(page, shelf.locator('[data-shelf-item^="character:"][data-shelf-item*="anna"]').last(), stage, 0.18, 0.4);
    await expect(page.getByTestId("stage-drop-character")).toBeVisible();
    await page.mouse.up();
    await expect.poll(async () => (await shown(page)).map((step) => step.position)).toEqual(["left"]);
    await expect(page.getByTestId("stage-inspector")).toBeVisible();

    await page.getByTestId("stage-back").click();
    await shelf.getByRole("radio", { name: labels.audio }).click();
    const tiles = shelf.locator('[data-shelf-item^="sound:"], [data-shelf-item^="music:"]');
    const kind = (await tiles.last().getAttribute("data-shelf-item"))!.split(":")[0];
    await dragTile(page, tiles.last(), stage, 0.5, 0.4);
    if (kind === "sound") await expect(label).toContainText(labels.sound);
    else await expect(label).toBeVisible();
    await page.mouse.up();
    await expect.poll(async () => (await steps(page)).filter((step) => step.type === kind).length).toBe(1);
  });
}

test("Esc or a release outside the stage drops nothing", async ({ page }) => {
  const stage = await openStage(page);
  const before = await steps(page);
  const tile = page.getByTestId("stage-shelf").getByTestId("shelf-tile").last();
  await dragTile(page, tile, stage, 0.5, 0.4);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect(await steps(page)).toEqual(before);
  await dragTile(page, tile, stage, 0.5, 1.2);
  await expect(page.getByTestId("stage-drop")).toHaveCount(0);
  await page.mouse.up();
  expect(await steps(page)).toEqual(before);
});

test("a picture dropped from a folder is imported and becomes the background", async ({ page }) => {
  const stage = await openStage(page);
  const transfer = await page.evaluateHandle(async () => {
    // Opaque and the stage's shape: a background by its look.
    const canvas = document.createElement("canvas");
    canvas.width = 32;
    canvas.height = 18;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#6af";
    context.fillRect(0, 0, 32, 18);
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((made) => resolve(made!), "image/png"));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const data = new DataTransfer();
    data.items.add(new File([bytes], "dropped_sky.png", { type: "image/png" }));
    return data;
  });
  await stage.dispatchEvent("dragover", { dataTransfer: transfer });
  await expect(page.getByTestId("stage-drop")).toContainText("as the background or a character");
  await stage.dispatchEvent("drop", { dataTransfer: transfer });
  await expect.poll(async () => (await steps(page)).find((step) => step.type === "background")?.asset).toContain("dropped_sky");
  await expect(stage).toBeVisible();
});

test("an old player template: the stage is a picture and the panel still edits", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("vn-mock-old-player", "1"));
  const stage = await openStage(page, { mode: "still" });
  await expect(page.getByTestId("stage-old-template")).toBeVisible();
  await expect(anna(page)).toHaveCount(0);
  const box = (await stage.boundingBox())!;
  await drag(page, { x: box.x + box.width / 2, y: box.y + box.height / 3 }, { x: 90, y: 0 });
  expect((await shown(page))[0].position).toBe("center");
  await page.getByTestId("stage-now-anna").click();
  await page.getByTestId("stage-inspector").getByLabel("Place X").fill("70");
  await page.getByTestId("stage-inspector").getByLabel("Place X").press("Enter");
  expect((await shown(page))[0].position).toEqual({ x: 0.7 });
});

test("a click on the words types there; Enter on the line too; Esc steps back", async ({ page }) => {
  const stage = await openStage(page);
  const line = await rect(page.locator('[data-stage-item="game.dialogue.text"]'));
  await page.mouse.click(line.x + 4, line.y + line.height / 2);
  await expect(page.getByTestId("stage-selected")).toHaveAttribute("data-stage-id", "game.dialogue.text");
  await expect(page.getByTestId("stage-text")).toHaveAttribute("data-ready", "true");
  await expect(page.getByRole("textbox", { name: "Type the line" })).toBeFocused();
  // Esc: typing → the line stays selected → nothing.
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("stage-text")).toHaveCount(0);
  await expect(page.getByTestId("stage-selected")).toHaveAttribute("data-stage-id", "game.dialogue.text");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("stage-text")).toHaveAttribute("data-ready", "true");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("stage-text")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("stage-selected")).toHaveCount(0);
  await expect(stage).toBeFocused();
});

test("character tiles are small squares, two or three in a row", async ({ page }) => {
  await openStage(page);
  await page.getByTestId("stage-shelf").getByRole("radio", { name: "Characters" }).click();
  const tiles = page.getByTestId("shelf-tile");
  const [one, two] = [await rect(tiles.nth(0)), await rect(tiles.nth(1))];
  expect(one.width).toBe(80);
  expect(two.y).toBe(one.y);
});

test("chosen tabs and places are neutral grey: violet means every scene", async ({ page }) => {
  await openStage(page);
  const grey = "rgb(55, 55, 59)";
  await expect(page.getByTestId("stage-shelf").getByRole("radio", { name: "Pictures" })).toHaveCSS("background-color", grey);
  await anna(page).focus();
  await expect(page.getByTestId("stage-inspector").getByRole("radio", { name: "Centre" })).toHaveCSS("background-color", grey);
});

test("the build has no test-only switch for the text field", async () => {
  // Playwright serves the same `npm run build` the desktop app ships.
  const { readdirSync, readFileSync } = await import("node:fs");
  const scripts = readdirSync("dist/assets").filter((name) => name.endsWith(".js"));
  const source = scripts.map((name) => readFileSync(`dist/assets/${name}`, "utf8")).join("");
  expect(source).toContain("stage-text-field");
  expect(source).not.toContain("STAGE_TEXT_PROBE");
  expect(scripts.filter((name) => name.includes("Probe"))).toEqual([]);
  expect(readFileSync("vite.config.ts", "utf8")).not.toContain("__STAGE");
});
