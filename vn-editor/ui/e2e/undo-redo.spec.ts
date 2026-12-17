import { expect, test, type Page } from "@playwright/test";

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
  await page.locator(".steps li button.step").filter({ hasText: "Nice" }).first().click();
}

const undo = (page: Page) => page.getByTestId("history-undo");
const redo = (page: Page) => page.getByTestId("history-redo");
const heading = (page: Page) => page.getByRole("heading", { name: "Scenes" });

test("toolbar buttons and keyboard shortcuts undo/redo a line edit", async ({ page }) => {
  await openRooftopNice(page);
  const text = page.getByLabel("Text");
  const original = await text.inputValue();
  await expect(undo(page)).toBeDisabled();
  await expect(redo(page)).toBeDisabled();
  await expect(undo(page)).toHaveAttribute("title", /Ctrl\/Cmd\+Z/);
  await expect(redo(page)).toHaveAttribute("title", /Ctrl\/Cmd\+Shift\+Z/);

  await text.fill("first edit");
  await text.blur();
  await expect(undo(page)).toBeEnabled();
  await expect(redo(page)).toBeDisabled();
  await undo(page).click();
  await expect(text).toHaveValue(original);
  await expect(undo(page)).toBeDisabled();
  await expect(redo(page)).toBeEnabled();
  await redo(page).click();
  await expect(text).toHaveValue("first edit");

  await text.fill("second edit");
  await heading(page).click();
  await expect(undo(page)).toBeEnabled();
  await page.keyboard.press("Control+z");
  await expect(text).toHaveValue("first edit");
  await page.keyboard.press("Control+Shift+z");
  await expect(text).toHaveValue("second edit");
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+y");
  await expect(text).toHaveValue("second edit");
});

test("typing coalesces, Ctrl+Z inside a field stays native, toolbar undo after blur reverts the whole field", async ({ page }) => {
  await openRooftopNice(page);
  const text = page.getByLabel("Text");
  const original = await text.inputValue();
  await text.click();
  await page.keyboard.press("Control+a");
  await text.pressSequentially("typed quickly", { delay: 5 });
  await expect(text).toHaveValue("typed quickly");
  // Focus is still inside the field: the app shortcut must not run, and the
  // browser's native text undo edits the field text itself.
  await page.keyboard.press("Control+z");
  expect((await state(page)).canRedo).toBe(false);
  await expect(text).not.toHaveValue("typed quickly");
  expect((await state(page)).canRedo).toBe(false);
  // Toolbar Undo blurs first and reverts the whole coalesced field edit.
  await undo(page).click();
  await expect(text).toHaveValue(original);
  await expect(redo(page)).toBeEnabled();
});

test("structural edits undo across tabs, local mirrors resync, selection is not restored", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();

  // 1. Add a scene step (structural).
  const beforeSteps = (await state(page)).snapshot.project.scenes.rooftop.steps.length;
  await page.getByRole("button", { name: "Add step" }).click();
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
  await page.getByTestId("open-legacy-fields").click();
  const width = page.locator('[data-theme-path="screen.base_width"] input[type="number"]');
  await width.fill("1200");
  await width.blur();
  await expect(width).toHaveValue("1200");
  await page.getByRole("button", { name: "Scenes", exact: true }).click();
  await page.keyboard.press("Control+z");
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.getByTestId("open-legacy-fields").click();
  await expect(width).toHaveValue("1280");
  // Editing another field after the undo must start from the restored theme,
  // not bring the undone width back.
  const height = page.locator('[data-theme-path="screen.base_height"] input[type="number"]');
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
  await page.getByTestId("open-legacy-fields").click();
  await page.getByRole("button", { name: "Content", exact: true }).click();
  const action = page.locator('[data-screens-field="help[0].rows[0]"]').getByLabel("Action");
  const original = await action.inputValue();
  await action.fill("Undo help edit");
  await action.blur();
  await page.getByRole("button", { name: "Scenes", exact: true }).click();
  await page.keyboard.press("Control+z");
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.getByTestId("open-legacy-fields").click();
  await page.getByRole("button", { name: "Content", exact: true }).click();
  await expect(action).toHaveValue(original);

  // Graph drag = one history step; undo restores the original position.
  await page.getByRole("button", { name: "Scenes", exact: true }).click();
  await page.locator(".rail").getByRole("button", { name: "Map", exact: true }).click();
  const before = (await state(page)).snapshot.project.scenes.rooftop.graph_pos;
  const node = page.getByTestId("scene-node-rooftop");
  const box = await node.boundingBox();
  if (!box) throw new Error("node not visible");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2 + 35, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await state(page)).snapshot.project.scenes.rooftop.graph_pos.x).not.toBe(before.x);
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await state(page)).snapshot.project.scenes.rooftop.graph_pos).toEqual(before);
  await expect(undo(page)).toBeDisabled();
});

test("hotspot overlay uses global history: one Ctrl+Z / undo button = one app undo", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await page.locator(".add-step select").selectOption("hotspots");
  await page.getByRole("button", { name: "Add step" }).click();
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
  const text = page.getByLabel("Text");
  const original = await text.inputValue();
  const saved = "saved edit";
  await text.fill(saved);
  await text.blur();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".notice[role=\"status\"]")).toContainText("Saved");
  expect((await state(page)).dirty).toBe(false);
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();

  await undo(page).click();
  await expect(text).toHaveValue(original);
  await expect(page.locator(".dirty")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeEnabled();
  await redo(page).click();
  await expect(text).toHaveValue(saved);
  await expect(page.locator(".dirty")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();

  await undo(page).click();
  await text.fill("new branch");
  await text.blur();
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
  await page.locator(".steps li button.step").filter({ hasText: "saved edit" }).first().click();
  await expect(page.getByLabel("Text")).toHaveValue(saved);
});
