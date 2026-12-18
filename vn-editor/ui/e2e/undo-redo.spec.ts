import { expect, test, type Page } from "@playwright/test";
import { searchAllSettings } from "./design";
import { dragSceneToFreeSpot } from "./map";
import { addStep, lineField, selectStepByText } from "./v2";

type EditorState = {
  canUndo: boolean;
  canRedo: boolean;
  dirty: boolean;
  sceneId: string | null;
  snapshot: {
    project: {
      scenes: Record<string, { steps: any[]; graph_pos: { x: number; y: number } }>;
    };
    theme: any;
    screens: any;
  };
  undo: () => void;
  redo: () => void;
  openPath: (path: string) => Promise<void>;
};

function state(page: Page): Promise<EditorState> {
  return page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => EditorState } })
      .__VN_EDITOR_STORE__;
    return store.getState();
  });
}

async function openRooftopNice(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await selectStepByText(page, "Nice");
}

const undo = (page: Page) => page.getByTestId("history-undo");
const redo = (page: Page) => page.getByTestId("history-redo");
const heading = (page: Page) => page.getByRole("heading", { name: "Scenes" });
const lineText = (page: Page) =>
  page.evaluate(() => {
    const state = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => EditorState } })
      .__VN_EDITOR_STORE__.getState();
    return state.snapshot.project.scenes[state.sceneId!].steps.find((step: any) => step.type === "line")?.text as string;
  });

test("toolbar buttons and keyboard shortcuts undo/redo a line edit", async ({ page }) => {
  await openRooftopNice(page);
  const text = await lineField(page);
  const original = (await text.textContent())!;
  await expect(undo(page)).toBeDisabled();
  await expect(redo(page)).toBeDisabled();
  await expect(undo(page)).toHaveAttribute("title", /Ctrl\/Cmd\+Z/);
  await expect(redo(page)).toHaveAttribute("title", /Ctrl\/Cmd\+Shift\+Z/);

  await text.fill("first edit");
  await expect.poll(() => lineText(page)).toBe("first edit");
  await page.keyboard.press("Escape");
  await expect(undo(page)).toBeEnabled();
  await expect(redo(page)).toBeDisabled();
  await undo(page).click();
  await expect.poll(() => lineText(page)).toBe(original);
  await expect(undo(page)).toBeDisabled();
  await expect(redo(page)).toBeEnabled();
  await redo(page).click();
  await expect.poll(() => lineText(page)).toBe("first edit");
  await expect(await lineField(page)).toHaveText("first edit");

  const again = await lineField(page);
  await again.fill("second edit");
  await expect.poll(() => lineText(page)).toBe("second edit");
  await page.keyboard.press("Escape");
  await heading(page).click();
  await expect(undo(page)).toBeEnabled();
  await page.keyboard.press("Control+z");
  await expect.poll(() => lineText(page)).toBe("first edit");
  await page.keyboard.press("Control+Shift+z");
  await expect.poll(() => lineText(page)).toBe("second edit");
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+y");
  await expect.poll(() => lineText(page)).toBe("second edit");
});

test("typing coalesces into one undo; toolbar undo after closing reverts the whole field", async ({ page }) => {
  await openRooftopNice(page);
  const text = await lineField(page);
  const original = (await text.textContent())!;
  await text.click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("typed quickly");
  await expect(text).toHaveText("typed quickly");
  await expect.poll(async () => (await state(page)).canUndo).toBe(true);
  // Ctrl+Z inside the field is the app's single undo: the whole coalesced run goes.
  await page.keyboard.press("Control+z");
  await expect.poll(() => lineText(page)).toBe(original);
  await expect(text).toHaveText(original);
  await page.keyboard.press("Escape");
  await redo(page).click();
  await expect.poll(() => lineText(page)).toBe("typed quickly");
  await undo(page).click();
  await expect.poll(() => lineText(page)).toBe(original);
  await expect(redo(page)).toBeEnabled();
});

test("structural edits undo across tabs, local mirrors resync, selection is not restored", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();

  // 1. Add a scene step (structural).
  const beforeSteps = (await state(page)).snapshot.project.scenes.rooftop.steps.length;
  await addStep(page, "line");
  await expect.poll(async () => (await state(page)).snapshot.project.scenes.rooftop.steps.length).toBe(beforeSteps + 1);

  // 2. Add and rename a variable (one structural step per action).
  await page.getByRole("button", { name: "Project", exact: true }).click();
  await page.getByRole("button", { name: "+ New variable" }).click();
  const name = page.getByLabel("Variable name variable_1");
  await name.fill("trust");
  await name.blur();
  await expect(page.getByLabel("Variable name trust")).toBeVisible();

  // Switch tabs and undo: the rename reverts, local Project field resyncs.
  await page.getByRole("button", { name: "Scenes", exact: true }).click();
  await page.keyboard.press("Control+z");
  await page.getByRole("button", { name: "Project", exact: true }).click();
  await expect(page.getByLabel("Variable name variable_1")).toBeVisible();
  await expect(page.getByLabel("Variable name trust")).toHaveCount(0);
  await redo(page).click();
  await expect(page.getByLabel("Variable name trust")).toBeVisible();

  // 3. Theme field edit; undo restores the local Design input too.
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  // "resolution" finds both game size rows on All settings.
  let all = await searchAllSettings(page, "resolution");
  const width = all.getByTestId("all-setting-screen.base_width").locator('input[type="number"]').first();
  await width.fill("1200");
  await width.blur();
  await expect(width).toHaveValue("1200");
  await page.getByRole("button", { name: "Scenes", exact: true }).click();
  await page.keyboard.press("Control+z");
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  all = await searchAllSettings(page, "resolution");
  await expect(width).toHaveValue("1280");
  // Editing another field after the undo must start from the restored theme,
  // not bring the undone width back.
  const height = all.getByTestId("all-setting-screen.base_height").locator('input[type="number"]').first();
  await height.fill("800");
  await height.blur();
  await expect(width).toHaveValue("1280");
  await expect(height).toHaveValue("800");
  expect((await state(page)).snapshot.theme.screen.base_width).toBe(1280);
  expect((await state(page)).snapshot.theme.screen.base_height).toBe(800);

  // Undo of the step add while another scene is selected keeps the selection.
  await page.getByRole("button", { name: "Scenes", exact: true }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Hallway/ }).click();
  expect((await state(page)).sceneId).toBe("hallway");
  // Undo chain: theme height, variable rename/add, then the step add.
  await page.keyboard.press("Control+z"); // theme height 800 -> 720
  await expect.poll(async () => (await state(page)).snapshot.theme.screen.base_height).toBe(720);
  await page.keyboard.press("Control+z"); // variable rename trust -> variable_1
  await page.keyboard.press("Control+z"); // variable add
  await page.keyboard.press("Control+z"); // step add
  await expect.poll(async () => (await state(page)).snapshot.project.scenes.rooftop.steps.length).toBe(beforeSteps);
  expect((await state(page)).sceneId).toBe("hallway");
});

test("screens content and graph drag each undo as one step", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();

  // Screens content help edit: one undo restores it.
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.getByRole("button", { name: "Content", exact: true }).click();
  const action = page.locator('[data-screens-field="help[0].rows[0]"]').getByLabel("Action");
  const original = await action.inputValue();
  await action.fill("Undo help edit");
  await action.blur();
  await page.getByRole("button", { name: "Scenes", exact: true }).click();
  await page.keyboard.press("Control+z");
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.getByRole("button", { name: "Content", exact: true }).click();
  await expect(action).toHaveValue(original);

  // Graph drag = one history step; undo restores the original position.
  await page.getByRole("button", { name: "Scenes", exact: true }).click();
  await page.locator(".rail").getByRole("button", { name: "Map", exact: true }).click();
  const before = (await state(page)).snapshot.project.scenes.rooftop.graph_pos;
  await dragSceneToFreeSpot(page, "rooftop");
  await expect.poll(async () => (await state(page)).snapshot.project.scenes.rooftop.graph_pos.x).not.toBe(before.x);
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await state(page)).snapshot.project.scenes.rooftop.graph_pos).toEqual(before);
  await expect(undo(page)).toBeDisabled();
});

test("hotspot overlay uses global history: one Ctrl+Z / undo button = one app undo", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await addStep(page, "hotspots");
  await page.getByTestId("add-hotspot-hotspots").click();

  const item = page.locator(".hotspot-item").first();
  await item.getByTestId("hotspot-draw-rect").click();
  const overlay = page.getByTestId("hotspot-edit-overlay");
  await expect(overlay).toHaveAttribute("data-tool", "rect");
  const points = () =>
    page.evaluate(() => {
      const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => EditorState } })
        .__VN_EDITOR_STORE__;
      const steps = store.getState().snapshot.project.scenes.rooftop.steps;
      return steps.find((step: any) => step.type === "hotspots")?.hotspots?.[0]?.area as
        | { kind: "rect"; x: number; y: number; w: number; h: number }
        | undefined;
    });
  await overlay.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const pt = (fx: number, fy: number) => ({ clientX: r.left + r.width * fx, clientY: r.top + r.height * fy, bubbles: true, pointerId: 1 });
    el.dispatchEvent(new PointerEvent("pointerdown", pt(0.2, 0.3)));
    window.dispatchEvent(new PointerEvent("pointermove", pt(0.6, 0.7)));
    window.dispatchEvent(new PointerEvent("pointerup", pt(0.6, 0.7)));
  });
  await expect.poll(async () => (await points())?.w).toBeGreaterThan(0.1);
  const drawn = await points();
  if (!drawn) throw new Error("hotspot area not committed");

  const handle = overlay.locator('.hotspot-edit-handle[data-handle="2"]');
  await handle.evaluate((el) => {
    const overlayEl = el.closest(".hotspot-edit-overlay")!;
    const r = overlayEl.getBoundingClientRect();
    const pt = (fx: number, fy: number) => ({ clientX: r.left + r.width * fx, clientY: r.top + r.height * fy, bubbles: true, pointerId: 1 });
    el.dispatchEvent(new PointerEvent("pointerdown", pt(0.6, 0.7)));
    window.dispatchEvent(new PointerEvent("pointermove", pt(0.8, 0.8)));
    window.dispatchEvent(new PointerEvent("pointerup", pt(0.8, 0.8)));
  });
  await expect.poll(async () => (await points())?.w).toBeGreaterThan(drawn.w);

  // Ctrl+Z outside an editable control triggers exactly one app undo (resize only).
  await page.getByRole("heading", { name: "Scenes" }).click();
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await points())?.w).toBeCloseTo(drawn.w, 2);
  // Redo the resize; the overlay undo button uses the same global history.
  await redo(page).click();
  await expect.poll(async () => (await points())?.w).toBeGreaterThan(drawn.w);
  await overlay.getByTestId("hotspot-undo").click();
  await expect.poll(async () => (await points())?.w).toBeCloseTo(drawn.w, 2);
  // One more undo removes the drawn shape, not the whole hotspot step.
  await overlay.getByTestId("hotspot-undo").click();
  await expect.poll(async () => (await points())?.w).not.toBeCloseTo(drawn.w, 2);
  expect((await state(page)).snapshot.project.scenes.rooftop.steps.some((step: any) => step.type === "hotspots")).toBe(true);
});

test("Save then undo re-dirties, new edit clears redo, opening resets history", async ({ page }) => {
  await openRooftopNice(page);
  const text = await lineField(page);
  const original = (await text.textContent())!;
  const saved = "saved edit";
  await text.fill(saved);
  await expect.poll(() => lineText(page)).toBe(saved);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".notice[role=\"status\"]")).toContainText("Saved");
  expect((await state(page)).dirty).toBe(false);
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();

  await undo(page).click();
  await expect.poll(() => lineText(page)).toBe(original);
  await expect(page.locator(".dirty")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeEnabled();
  await redo(page).click();
  await expect.poll(() => lineText(page)).toBe(saved);
  await expect(page.locator(".dirty")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();

  await undo(page).click();
  await expect.poll(() => lineText(page)).toBe(original);
  const branch = await lineField(page);
  await branch.fill("new branch");
  await expect.poll(() => lineText(page)).toBe("new branch");
  await page.keyboard.press("Escape");
  await expect(redo(page)).toBeDisabled();

  await page.evaluate(async () => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => EditorState } })
      .__VN_EDITOR_STORE__;
    await store.getState().openPath("demo");
  });
  await expect(undo(page)).toBeDisabled();
  await expect(redo(page)).toBeDisabled();
  expect((await state(page)).canUndo).toBe(false);
  expect((await state(page)).canRedo).toBe(false);
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await selectStepByText(page, "saved edit");
  await expect(await lineField(page)).toHaveText(saved);
});
