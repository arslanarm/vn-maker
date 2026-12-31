import { expect, test, type Page } from "@playwright/test";
import { saveAndWait } from "./preview";
import { openAllSettingsFor, searchAllSettings, setInvalidBaseWidth } from "./design";
import { panel, selectStep, showMoments } from "./v2";

type EditorSlice = {
  canUndo: boolean;
  canRedo: boolean;
  dirty: boolean;
  sceneId: string | null;
  snapshot: {
    project: {
      meta: { title: string; game_id: string | null; start_scene: string; variables: Array<{ id: string; kind: string; default: unknown }> };
      scenes: Record<string, { title: string; steps: any[]; exit: any; graph_pos: { x: number; y: number } }>;
      characters: Record<string, any>;
    };
    theme: any;
    screens: any;
    assets: Array<{ path: string }>;
  };
  recoveryPrompt: unknown;
  undo: () => void;
  redo: () => void;
  openPath: (path: string) => Promise<void>;
  flushRecovery: () => Promise<void>;
};

function state(page: Page): Promise<EditorSlice> {
  return page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => EditorSlice } })
      .__VN_EDITOR_STORE__;
    return store.getState();
  });
}

async function openDemo(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
}

const undo = (page: Page) => page.getByTestId("history-undo");
const redo = (page: Page) => page.getByTestId("history-redo");
const heading = (page: Page) => page.getByRole("heading", { name: "Scenes" });

test("characters, project meta and variables undo/redo as separate steps", async ({ page }) => {
  await openDemo(page);
  // Characters: add, rename display name, colour, expression, remove expression, delete character.
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.getByRole("button", { name: "Characters", exact: true }).click();
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByRole("menuitem", { name: "New character", exact: true }).click();
  expect((await state(page)).snapshot.project.characters.character).toBeTruthy();
  const display = page.getByLabel("Display name", { exact: true });
  await display.fill("QA Hero");
  await display.blur();
  expect((await state(page)).snapshot.project.characters.character.display_name).toBe("QA Hero");
  await undo(page).click();
  await expect(display).toHaveValue("New character");
  await redo(page).click();
  await expect(display).toHaveValue("QA Hero");

  await page.getByRole("button", { name: "Use own colour", exact: true }).click();
  const colour = page.getByLabel("Name colour", { exact: true });
  await colour.fill("#112233");
  await expect.poll(async () => (await state(page)).snapshot.project.characters.character.name_color).toBe("#112233");
  await undo(page).click();
  expect((await state(page)).snapshot.project.characters.character.name_color).toBe("#e8eefc");
  await undo(page).click();
  expect((await state(page)).snapshot.project.characters.character.name_color).toBeUndefined();
  await redo(page).click();
  expect((await state(page)).snapshot.project.characters.character.name_color).toBe("#e8eefc");
  await redo(page).click();
  expect((await state(page)).snapshot.project.characters.character.name_color).toBe("#112233");

  await page.getByTestId("add-expression-toggle").click();
  await page.getByLabel("New expression name").fill("smile");
  await page.locator(".add-expression .asset-picker-field button").first().click();
  const dialog = page.getByRole("dialog");
  await dialog.locator(".asset-picker-tile", { hasText: "anna_neutral" }).click();
  await dialog.getByRole("button", { name: "Use selected" }).click();
  await page.getByRole("button", { name: "Add expression" }).click();
  expect(Object.keys((await state(page)).snapshot.project.characters.character.expressions)).toEqual(["smile"]);
  await undo(page).click();
  expect(Object.keys((await state(page)).snapshot.project.characters.character.expressions)).toEqual([]);
  await redo(page).click();
  expect(Object.keys((await state(page)).snapshot.project.characters.character.expressions)).toEqual(["smile"]);

  await page.locator(".expressions .expression-card").getByRole("button", { name: "Remove" }).click();
  await expect(page.getByTestId("expression-remove-dialog")).toContainText("not used");
  await page.getByTestId("expression-remove-confirm").click();
  expect(Object.keys((await state(page)).snapshot.project.characters.character.expressions)).toEqual([]);
  await undo(page).click();
  expect(Object.keys((await state(page)).snapshot.project.characters.character.expressions)).toEqual(["smile"]);

  await page.getByRole("button", { name: "Delete", exact: true }).click();
  expect((await state(page)).snapshot.project.characters.character).toBeUndefined();
  await undo(page).click();
  expect((await state(page)).snapshot.project.characters.character).toBeTruthy();
  expect((await state(page)).snapshot.project.characters.character.expressions.smile).toBeTruthy();

  // Project meta: title, Save ID, start scene.
  await page.getByRole("button", { name: "Project", exact: true }).click();
  const title = page.getByLabel("Title", { exact: true });
  await title.fill("QA Title");
  await title.blur();
  await expect.poll(async () => (await state(page)).snapshot.project.meta.title).toBe("QA Title");
  await page.locator(".project-screen h2").click();
  await page.keyboard.press("Control+z");
  await expect(title).toHaveValue("Крыша");
  await page.keyboard.press("Control+y");
  await expect(title).toHaveValue("QA Title");

  const saveId = page.locator(".project-screen label").filter({ hasText: "Save ID" }).locator("input");
  const originalId = (await state(page)).snapshot.project.meta.game_id;
  await saveId.fill("qa_save_id");
  await saveId.blur();
  await expect.poll(async () => (await state(page)).snapshot.project.meta.game_id).toBe("qa_save_id");
  await page.locator(".project-screen h2").click();
  await page.keyboard.press("Control+z");
  await expect(saveId).toHaveValue(originalId ?? "");
  await page.keyboard.press("Control+y");
  await expect(saveId).toHaveValue("qa_save_id");

  const start = page.locator(".project-screen label").filter({ hasText: "Start scene" }).locator("select");
  await start.selectOption("hallway");
  await expect.poll(async () => (await state(page)).snapshot.project.meta.start_scene).toBe("hallway");
  await page.locator(".project-screen h2").click();
  await page.keyboard.press("Control+z");
  await expect(start).toHaveValue("rooftop");
  await page.keyboard.press("Control+y");
  await expect(start).toHaveValue("hallway");

  // Variables: add, rename, type, default, delete with undo/redo.
  await page.getByRole("button", { name: "+ New variable" }).click();
  await expect(page.getByLabel("Variable name variable_1")).toBeVisible();
  const name = page.getByLabel("Variable name variable_1");
  await name.fill("trust");
  await name.blur();
  await expect(page.getByLabel("Variable name trust")).toBeVisible();
  await page.getByLabel("Variable type trust").selectOption("int");
  const def = page.getByLabel("Variable default trust");
  await def.fill("7");
  await def.blur();
  await expect.poll(async () => (await state(page)).snapshot.project.meta.variables.find((v) => v.id === "trust")?.default).toBe(7);
  await page.locator(".project-screen h2").click();
  await page.keyboard.press("Control+z"); // default 7 -> 0
  await expect(page.getByLabel("Variable default trust")).toHaveValue("0");
  await page.keyboard.press("Control+z"); // int -> bool
  await expect(page.getByLabel("Variable type trust")).toHaveValue("bool");
  await page.keyboard.press("Control+z"); // rename trust -> variable_1
  await expect(page.getByLabel("Variable name variable_1")).toBeVisible();
  await page.keyboard.press("Control+z"); // delete add
  await expect(page.getByLabel("Variable name variable_1")).toHaveCount(0);
  await redo(page).click(); // add back
  await expect(page.getByLabel("Variable name variable_1")).toBeVisible();
  await page.getByRole("button", { name: "Delete variable variable_1" }).click();
  await expect(page.getByLabel("Variable name variable_1")).toHaveCount(0);
  await undo(page).click();
  await expect(page.getByLabel("Variable name variable_1")).toBeVisible();
});

test("scenes: rename, add/delete scene, start flag, steps duplicate/reorder/delete and exit edits undo", async ({ page }) => {
  await openDemo(page);
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  const sceneTitle = page.getByLabel("Scene title");
  const originalTitle = await sceneTitle.inputValue();
  await sceneTitle.fill("QA Rooftop");
  await sceneTitle.blur();
  await heading(page).click();
  await page.keyboard.press("Control+z");
  await expect(sceneTitle).toHaveValue(originalTitle);
  await page.keyboard.press("Control+y");
  await expect(sceneTitle).toHaveValue("QA Rooftop");
  await page.keyboard.press("Control+z");

  // Duplicate, reorder (Alt+ArrowDown on the step card), delete a step.
  const before = (await state(page)).snapshot.project.scenes.rooftop.steps.length;
  await selectStep(page, 0);
  await panel(page).getByTestId("stage-duplicate-step").click();
  await expect.poll(async () => (await state(page)).snapshot.project.scenes.rooftop.steps.length).toBe(before + 1);
  await undo(page).click();
  await expect.poll(async () => (await state(page)).snapshot.project.scenes.rooftop.steps.length).toBe(before);
  await redo(page).click();
  await expect.poll(async () => (await state(page)).snapshot.project.scenes.rooftop.steps.length).toBe(before + 1);
  await undo(page).click();

  const firstKind = (await state(page)).snapshot.project.scenes.rooftop.steps[0].type;
  const secondKind = (await state(page)).snapshot.project.scenes.rooftop.steps[1].type;
  await page.getByTestId("strip-step-0").focus();
  await page.keyboard.press("Alt+ArrowDown");
  await expect.poll(async () => (await state(page)).snapshot.project.scenes.rooftop.steps[1].type).toBe(firstKind);
  await heading(page).click();
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await state(page)).snapshot.project.scenes.rooftop.steps[1].type).toBe(secondKind);

  await selectStep(page, before - 1);
  await panel(page).getByTestId("stage-delete-step").click();
  await expect.poll(async () => (await state(page)).snapshot.project.scenes.rooftop.steps.length).toBe(before - 1);
  await undo(page).click();
  await expect.poll(async () => (await state(page)).snapshot.project.scenes.rooftop.steps.length).toBe(before);

  // Exit edit -> goto, then undo.
  await showMoments(page);
  await page.getByTestId("moment-ending").click();
  const ending = panel(page);
  const originalExit = (await state(page)).snapshot.project.scenes.rooftop.exit.type;
  const kinds = ending.getByRole("radiogroup").first();
  await kinds.getByRole("radio", { name: "Go to scene" }).click();
  await expect.poll(async () => (await state(page)).snapshot.project.scenes.rooftop.exit.type).toBe("goto");
  await heading(page).click();
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await state(page)).snapshot.project.scenes.rooftop.exit.type).toBe(originalExit);
  await expect(kinds.getByRole("radio", { name: "Choice" })).toHaveAttribute("aria-checked", "true");

  // New scene: add, rename, set start, delete with undo.
  const sceneIds = Object.keys((await state(page)).snapshot.project.scenes);
  await page.getByRole("button", { name: "+ Scene" }).click();
  await expect.poll(async () => Object.keys((await state(page)).snapshot.project.scenes).length).toBe(sceneIds.length + 1);
  const newId = Object.keys((await state(page)).snapshot.project.scenes).find((id) => !sceneIds.includes(id))!;
  await page.getByLabel("Scene title").fill("QA Scene");
  await heading(page).click();
  expect((await state(page)).snapshot.project.scenes[newId].title).toBe("QA Scene");
  await page.locator(".scene-list").getByRole("button", { name: /Hallway/ }).click();
  await page.getByRole("button", { name: "Set as start" }).click();
  await expect.poll(async () => (await state(page)).snapshot.project.meta.start_scene).toBe("hallway");
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await state(page)).snapshot.project.meta.start_scene).toBe("rooftop");
  await page.getByRole("button", { name: "QA Scene" }).click();
  await page.getByRole("button", { name: "Delete scene" }).click();
  await expect.poll(async () => (await state(page)).snapshot.project.scenes[newId]).toBeUndefined();
  await undo(page).click();
  expect((await state(page)).snapshot.project.scenes[newId]).toBeTruthy();

  // Graph Arrange is one step and undo restores all positions.
  await page.locator(".rail").getByRole("button", { name: "Map", exact: true }).click();
  const beforePos = (await state(page)).snapshot.project.scenes;
  await page.getByRole("button", { name: "Arrange" }).click();
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await state(page)).snapshot.project.scenes.rooftop.graph_pos).toEqual(beforePos.rooftop.graph_pos);
  expect((await state(page)).snapshot.project.scenes[newId].graph_pos).toEqual(beforePos[newId].graph_pos);
});

test("Design: decorations, row reset, reset all and validation refresh undo cleanly", async ({ page }) => {
  await openDemo(page);
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await expect(page.getByTestId("v2-empty-design")).toBeVisible();
  // v2: decorations come from the Add element palette on the title screen.
  await page.getByTestId("palette-add-title_decoration").click();
  await expect.poll(async () => ((await state(page)).snapshot.theme.title.decorations ?? []).length).toBe(1);
  await page.keyboard.press("Control+z");
  await expect.poll(async () => ((await state(page)).snapshot.theme.title.decorations ?? []).length).toBe(0);
  await redo(page).click();
  await expect.poll(async () => ((await state(page)).snapshot.theme.title.decorations ?? []).length).toBe(1);

  // A changed setting resets from its row (v2 has a reset per row, not per section).
  const titleAll = await openAllSettingsFor(page, "title.background");
  const bgRow = titleAll.getByTestId("all-setting-title.background_color");
  await bgRow.locator('input[type="color"]').fill("#123456");
  await expect.poll(async () => (await state(page)).snapshot.theme.title.background_color).toBe("#123456");
  await bgRow.locator(".v2-reset").click();
  await expect.poll(async () => (await state(page)).snapshot.theme.title.background_color).not.toBe("#123456");
  await undo(page).click();
  await expect.poll(async () => (await state(page)).snapshot.theme.title.background_color).toBe("#123456");

  const all = await searchAllSettings(page, "Game width");
  const width = all.getByTestId("all-setting-screen.base_width").locator("input[type=number]").first();
  await width.fill("1200");
  await width.blur();
  await expect.poll(async () => (await state(page)).snapshot.theme.screen.base_width).toBe(1200);
  // Resetting the look keeps the screen size and the words; Undo brings the look back.
  const before = (await state(page)).snapshot.theme;
  await all.getByTestId("reset-all-theme").click();
  await page.getByTestId("confirm-accept").click();
  await expect.poll(async () => (await state(page)).snapshot.theme.title?.background_color).not.toBe("#123456");
  const reset = (await state(page)).snapshot.theme;
  expect(reset.screen.base_width).toBe(1200);
  expect(reset.strings).toEqual(before.strings);
  await undo(page).click();
  await expect.poll(async () => (await state(page)).snapshot.theme.title.background_color).toBe("#123456");

  // Validation after undo: invalid width -> Problems; undo -> cleared after debounce.
  // v2 number fields clamp to their range, so the bad value comes from the file.
  await setInvalidBaseWidth(page, 0);
  await expect.poll(async () => {
    const current = await page.evaluate(() => {
      const s = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { snapshot: { issues: Array<{ field?: string; message: string }> } } } }).__VN_EDITOR_STORE__.getState();
      return s.snapshot.issues.map((i) => `${i.field}:${i.message}`);
    });
    return current.some((item) => item.includes("screen.base_width must be"));
  }).toBe(true);
  await expect(width).toHaveValue("0");
  await undo(page).click();
  await expect(width).toHaveValue("1200");
  await expect.poll(async () => {
    const current = await page.evaluate(() => {
      const s = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { snapshot: { issues: Array<{ field?: string; message: string }> } } } }).__VN_EDITOR_STORE__.getState();
      return s.snapshot.issues.map((i) => `${i.field}:${i.message}`);
    });
    return current.some((item) => item.includes("screen.base_width must be"));
  }).toBe(false);
});

test("Screens content splash, jukebox, achievements and extras order undo/redo as steps", async ({ page }) => {
  await openDemo(page);
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.getByRole("button", { name: "Content", exact: true }).click();

  await page.locator('[data-screens-add="splash"]').click();
  await expect.poll(async () => (await state(page)).snapshot.screens.splash.length).toBe(2);
  const splashText = page.locator('[data-screens-field="splash[1]"] textarea');
  const addedText = await splashText.inputValue();
  await splashText.fill("QA splash");
  await splashText.blur();
  await undo(page).click(); // reverts the text edit
  await expect(splashText).toHaveValue(addedText);
  await undo(page).click(); // removes the added entry
  await expect.poll(async () => (await state(page)).snapshot.screens.splash.length).toBe(1);
  await redo(page).click();
  await redo(page).click();
  await expect.poll(async () => (await state(page)).snapshot.screens.splash.length).toBe(2);
  await expect(page.locator('[data-screens-field="splash[1]"] textarea')).toHaveValue("QA splash");

  await page.locator('[data-screens-add="jukebox"]').click();
  await expect.poll(async () => (await state(page)).snapshot.screens.jukebox.tracks.length).toBe(3);
  await undo(page).click();
  await expect.poll(async () => (await state(page)).snapshot.screens.jukebox.tracks.length).toBe(2);
  await redo(page).click();
  await expect.poll(async () => (await state(page)).snapshot.screens.jukebox.tracks.length).toBe(3);

  await page.locator('[data-screens-add="achievements"]').click();
  await expect.poll(async () => (await state(page)).snapshot.screens.achievements.length).toBe(4);
  await undo(page).click();
  await expect.poll(async () => (await state(page)).snapshot.screens.achievements.length).toBe(3);

  const beforeOrder = (await state(page)).snapshot.screens.extras_order;
  await page.locator('[data-screens-field="extras_order"] [data-move="down"]').first().click();
  await expect.poll(async () => (await state(page)).snapshot.screens.extras_order[0]).toBe(beforeOrder[1]);
  await page.locator(".screens-content h2").click();
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await state(page)).snapshot.screens.extras_order).toEqual(beforeOrder);
});

test("non-undoable actions (tabs, selection, Save, asset import/delete, export tab) add no history", async ({ page }) => {
  await openDemo(page);
  // Navigation/selection before any edit.
  await page.getByRole("button", { name: "Project", exact: true }).click();
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.getByRole("button", { name: "Characters", exact: true }).click();
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.getByRole("button", { name: "Pictures", exact: true }).click();
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Scenes", exact: true }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Hallway/ }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  expect((await state(page)).canUndo).toBe(false);
  expect((await state(page)).canRedo).toBe(false);

  // Asset import via the Assets dialog must not add history or touch dirty.
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.getByRole("button", { name: "Pictures", exact: true }).click();
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByRole("menuitem", { name: "Import files…", exact: true }).click();
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64",
  );
  await page.getByRole("dialog").locator('input[type="file"]').first().setInputFiles({ name: "qa.png", mimeType: "image/png", buffer: png });
  await page.getByRole("dialog").getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByRole("dialog").locator(".notice")).toContainText("Added 1 file");
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await expect.poll(async () => (await state(page)).snapshot.assets.some((a) => a.path.endsWith("qa.png"))).toBe(true);
  expect((await state(page)).canUndo).toBe(false);
  expect((await state(page)).dirty).toBe(false);
  await page.getByRole("button", { name: "Pictures", exact: true }).click();
  await page.locator('.asset-card[data-asset-path="assets/images/qa.png"] .asset-card-pick').click();
  await page.getByTestId("library-asset-detail").getByRole("button", { name: "Delete", exact: true }).click();
  await expect.poll(async () => (await state(page)).snapshot.assets.some((a) => a.path.endsWith("qa.png"))).toBe(false);
  expect((await state(page)).canUndo).toBe(false);
  expect((await state(page)).dirty).toBe(false);

  // Edit, Save (no history step), then one undo returns the pre-save edit.
  await page.getByRole("button", { name: "Scenes", exact: true }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await page.getByLabel("Scene title").fill("Saved then undone");
  await heading(page).click();
  await expect(undo(page)).toBeEnabled();
  await saveAndWait(page, () => page.getByRole("button", { name: "Save", exact: true }).click());
  await expect(undo(page)).toBeEnabled();
  await undo(page).click();
  await expect(page.getByLabel("Scene title")).toHaveValue("Rooftop");
  await expect(page.locator(".dirty")).toBeVisible();
});

test("recovery timer writes after 2s, ru prompt/undo labels, quota + too-large notices", async ({ page }) => {
  await openDemo(page);
  // Select Russian before making the edit; header language persists in localStorage.
  const lang = page.getByTestId("language-switch");
  await lang.selectOption("ru");
  await expect(page.getByTestId("history-undo")).toHaveAttribute("title", /Отменить/);
  await expect(page.getByTestId("history-redo")).toHaveAttribute("title", /Повторить/);
  await page.getByRole("button", { name: "Проект", exact: true }).click();
  const title = page.getByLabel("Название", { exact: true });
  await title.fill("Таймер восстановления");
  await title.blur();
  // No flushRecovery call: the store timer must write the first copy ~2s after the edit.
  await expect.poll(async () => page.evaluate(() => localStorage.getItem("vn-editor-recovery:demo")), { timeout: 5000 }).not.toBeNull();

  await page.reload();
  await page.getByRole("button", { name: "Открыть демо-проект" }).click();
  const prompt = page.getByTestId("recovery-prompt");
  await expect(prompt).toBeVisible();
  await expect(prompt).toContainText("Восстановить несохранённые изменения?");
  await expect(page.getByTestId("recovery-restore")).toHaveText("Восстановить");
  await expect(page.getByTestId("recovery-discard")).toHaveText("Удалить несохранённые изменения");
  await page.getByTestId("recovery-discard").click();
  await expect(prompt).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("vn-editor-recovery:demo"))).toBeNull();

  // Quota error: one plain notice, no crash, editing continues.
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    (window as unknown as { __origSetItem: typeof original }).__origSetItem = original;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (String(key).startsWith("vn-editor-recovery:")) {
        throw new DOMException("quota", "QuotaExceededError");
      }
      return original.call(this, key, value);
    };
  });
  await page.getByRole("button", { name: "Сцены", exact: true }).click();
  await page.getByLabel("Название сцены").fill("Квота");
  await page.getByLabel("Название сцены").blur();
  await page.evaluate(async () => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => EditorSlice } }).__VN_EDITOR_STORE__;
    await store.getState().flushRecovery();
  });
  await expect(page.locator('.notice[role="status"]')).toContainText("Автосохранение не смогло записать резервную копию");
  const recoveryNotice = page.locator('.notice[role="status"]');
  await page.waitForTimeout(4400);
  await expect(recoveryNotice).toContainText("Автосохранение не смогло записать резервную копию");
  await page.evaluate(() => {
    const original = (window as unknown as { __origSetItem: typeof Storage.prototype.setItem }).__origSetItem;
    Storage.prototype.setItem = original;
  });
  await page.reload();
  await expect(page.getByTestId("recovery-prompt")).toHaveCount(0);

  // Too-large snapshot notice: no recovery file, project folder untouched.
  await page.getByRole("button", { name: /Открыть демо-проект|Open demo project/ }).click();
  await expect(page.getByRole("heading", { name: "Сцены" })).toBeVisible();
  const huge = "x".repeat(2 * 1024 * 1024 + 4096);
  const stepIndex = await page.evaluate((text) => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    const s = store.getState();
    const scene = s.snapshot!.project.scenes.rooftop;
    const index = scene.steps.findIndex((step: any) => step.type === "line");
    const next = { ...scene.steps[index], text };
    s.updateStep("rooftop", index, next);
    return index;
  }, huge);
  expect(stepIndex).toBeGreaterThanOrEqual(0);
  await page.evaluate(async () => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => EditorSlice } }).__VN_EDITOR_STORE__;
    await store.getState().flushRecovery();
  });
  await expect(page.getByTestId("recovery-too-big")).toContainText("2 МиБ");
  await expect(page.locator('.notice[role="status"]')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("vn-editor-recovery:demo"))).toBeNull();
});
