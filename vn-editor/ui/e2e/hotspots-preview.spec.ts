import { expect, test, type Frame } from "@playwright/test";
import { addStep, panel } from "./v2";

function mockFrame(page: import("@playwright/test").Page): Frame {
  const frame = page.frames().find((item) => item.url().includes("mock-player"));
  if (!frame) throw new Error("mock preview frame not found");
  return frame;
}

async function waitMockFrame(page: import("@playwright/test").Page): Promise<Frame> {
  await expect(page.frameLocator('iframe[data-testid="preview-frame"]').locator("#still-scene")).toBeVisible({ timeout: 8000 });
  await page.waitForTimeout(250);
  return mockFrame(page);
}

async function addHotspotsStep(page: import("@playwright/test").Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await addStep(page, "hotspots");
  await panel(page).getByTestId("add-hotspot-hotspots").click();
}

test("draw rect on preview, aspect switch keeps normalized coords, numeric fields sync", async ({ page }) => {
  await addHotspotsStep(page);
  const item = panel(page).locator(".hotspot-item").first();
  await item.getByTestId("hotspot-draw-rect").click();
  const overlay = page.getByTestId("hotspot-edit-overlay");
  await expect(overlay).toHaveAttribute("data-tool", "rect");
  await expect(overlay).toHaveCSS("pointer-events", "auto");
  const box = await overlay.boundingBox();
  if (!box) throw new Error("no overlay box");
  await overlay.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const pt = (fx: number, fy: number) => ({ clientX: r.left + r.width * fx, clientY: r.top + r.height * fy, bubbles: true, pointerId: 1 });
    el.dispatchEvent(new PointerEvent("pointerdown", pt(0.2, 0.3)));
    window.dispatchEvent(new PointerEvent("pointermove", pt(0.6, 0.7)));
    window.dispatchEvent(new PointerEvent("pointerup", pt(0.6, 0.7)));
  });
  await expect.poll(async () => page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { snapshot: { project: { scenes: Record<string, { steps: any[] }> } } } } }).__VN_EDITOR_STORE__;
    return store.getState().snapshot.project.scenes.rooftop.steps.find((s) => s.type === "hotspots").hotspots[0].area.x;
  })).toBeCloseTo(0.2, 1);
  const area = await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { snapshot: { project: { scenes: Record<string, { steps: any[] }> } } } } }).__VN_EDITOR_STORE__;
    const steps = store.getState().snapshot.project.scenes.rooftop.steps;
    const step = steps.find((s) => s.type === "hotspots");
    return step.hotspots[0].area;
  });
  expect(area.kind).toBe("rect");
  expect(area.x).toBeCloseTo(0.2, 1);
  expect(area.y).toBeCloseTo(0.3, 1);
  expect(area.w).toBeCloseTo(0.4, 1);
  expect(area.h).toBeCloseTo(0.4, 1);
  await expect(item.locator('[data-issue-field$=".area.x"]')).toHaveValue(String(area.x));
  // Switch aspect: the same normalized rect is still shown at same % coordinates.
  await page.locator('[data-aspect="21:9"]').click();
  await page.waitForTimeout(350);
  await expect(page.locator('[data-aspect="21:9"]')).toHaveClass(/active/);
  const shape = overlay.locator("rect.hotspot-shape").first();
  expect(Number(await shape.getAttribute("x"))).toBeCloseTo(area.x, 2);
  await expect(page.getByTestId("hotspot-move-handle")).toBeVisible();
  // Resize via corner handle keeps normalized coordinates valid.
  const handle = overlay.locator('.hotspot-edit-handle[data-handle="2"]');
  await handle.evaluate((el) => {
    const overlayEl = el.closest(".hotspot-edit-overlay")!;
    const r = overlayEl.getBoundingClientRect();
    const pt = (fx: number, fy: number) => ({ clientX: r.left + r.width * fx, clientY: r.top + r.height * fy, bubbles: true, pointerId: 1 });
    el.dispatchEvent(new PointerEvent("pointerdown", pt(0.6, 0.7)));
    window.dispatchEvent(new PointerEvent("pointermove", pt(0.8, 0.8)));
    window.dispatchEvent(new PointerEvent("pointerup", pt(0.8, 0.8)));
  });
  await expect.poll(async () => page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { snapshot: { project: { scenes: Record<string, { steps: any[] }> } } } } }).__VN_EDITOR_STORE__;
    return store.getState().snapshot.project.scenes.rooftop.steps.find((s) => s.type === "hotspots").hotspots[0].area.w;
  })).toBeGreaterThan(area.w);
  await overlay.getByTestId("hotspot-undo").click();
});

test("drag polygon point, add points, enforce 64-point limit", async ({ page }) => {
  await addHotspotsStep(page);
  const item = panel(page).locator(".hotspot-item").first();
  await item.getByLabel("Area shape").selectOption("polygon");
  await item.getByTestId("hotspot-draw-polygon").click();
  const overlay = page.getByTestId("hotspot-edit-overlay");
  await expect(overlay).toHaveAttribute("data-tool", "polygon");
  await overlay.scrollIntoViewIfNeeded();
  const handle = overlay.locator('.hotspot-edit-handle.point[data-point="0"]');
  await expect(handle).toBeVisible({ timeout: 8000 });
  const sb = await overlay.boundingBox();
  const hb = await handle.boundingBox();
  if (!sb || !hb) throw new Error("no handles");
  const beforePoints = await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { snapshot: { project: { scenes: Record<string, { steps: any[] }> } } } } }).__VN_EDITOR_STORE__;
    return store.getState().snapshot.project.scenes.rooftop.steps.find((s) => s.type === "hotspots").hotspots[0].area.points.length;
  });
  await handle.hover();
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(sb.x + sb.width * 0.6, sb.y + sb.height * 0.6, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { snapshot: { project: { scenes: Record<string, { steps: any[] }> } } } } }).__VN_EDITOR_STORE__;
    return store.getState().snapshot.project.scenes.rooftop.steps.find((s) => s.type === "hotspots").hotspots[0].area.points[0].x;
  })).toBeGreaterThan(0.5);
  const first = await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { snapshot: { project: { scenes: Record<string, { steps: any[] }> } } } } }).__VN_EDITOR_STORE__;
    const step = store.getState().snapshot.project.scenes.rooftop.steps.find((s) => s.type === "hotspots");
    return step.hotspots[0].area.points[0];
  });
  expect(first.x).toBeGreaterThan(0.5);
  expect(first.y).toBeGreaterThan(0.5);
  await expect.poll(async () => page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { snapshot: { project: { scenes: Record<string, { steps: any[] }> } } } } }).__VN_EDITOR_STORE__;
    return store.getState().snapshot.project.scenes.rooftop.steps.find((s) => s.type === "hotspots").hotspots[0].area.points.length;
  })).toBe(beforePoints);
  // Real click on empty background adds a point while polygon tool is active.
  await page.mouse.click(sb.x + sb.width * 0.3, sb.y + sb.height * 0.8);
  await expect.poll(async () => (await item.locator(".hotspot-points .row").count())).toBe(beforePoints + 1);
  const add = item.getByTestId("hotspot-add-point");
  for (let i = 0; i < 60; i += 1) await add.click();
  await expect(add).toBeDisabled();
  await expect(add).toContainText("64/64");
  // Alt-click removes a polygon vertex (until 3 remain); double-click closes the polygon tool.
  const before = await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { snapshot: { project: { scenes: Record<string, { steps: any[] }> } } } } }).__VN_EDITOR_STORE__;
    return store.getState().snapshot.project.scenes.rooftop.steps.find((s) => s.type === "hotspots").hotspots[0].area.points.length;
  });
  const last = overlay.locator(".hotspot-edit-handle.point").last();
  await last.click({ modifiers: ["Alt"] });
  await expect.poll(async () => page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { snapshot: { project: { scenes: Record<string, { steps: any[] }> } } } } }).__VN_EDITOR_STORE__;
    return store.getState().snapshot.project.scenes.rooftop.steps.find((s) => s.type === "hotspots").hotspots[0].area.points.length;
  })).toBe(before - 1);
  // Drag the polygon via the move handle: shape moves, point count unchanged.
  const moveHandle = overlay.getByTestId("hotspot-move-handle");
  const mb = await moveHandle.boundingBox();
  const beforeMove = await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { snapshot: { project: { scenes: Record<string, { steps: any[] }> } } } } }).__VN_EDITOR_STORE__;
    return store.getState().snapshot.project.scenes.rooftop.steps.find((s) => s.type === "hotspots").hotspots[0].area.points.length;
  });
  await page.mouse.move(mb!.x + mb!.width / 2, mb!.y + mb!.height / 2);
  await page.mouse.down();
  await page.mouse.move(mb!.x + mb!.width / 2 + 20, mb!.y + mb!.height / 2 + 15, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { snapshot: { project: { scenes: Record<string, { steps: any[] }> } } } } }).__VN_EDITOR_STORE__;
    return store.getState().snapshot.project.scenes.rooftop.steps.find((s) => s.type === "hotspots").hotspots[0].area.points.length;
  })).toBe(beforeMove);
  await page.mouse.dblclick(sb.x + sb.width * 0.15, sb.y + sb.height * 0.85);
  await expect(overlay).toHaveAttribute("data-tool", "select");
  await expect.poll(async () => page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { snapshot: { project: { scenes: Record<string, { steps: any[] }> } } } } }).__VN_EDITOR_STORE__;
    return store.getState().snapshot.project.scenes.rooftop.steps.find((s) => s.type === "hotspots").hotspots[0].area.points.length;
  })).toBe(before - 1);
});

test("polygon tool adds a point after double-click finish and re-select", async ({ page }) => {
  await addHotspotsStep(page);
  const item = panel(page).locator(".hotspot-item").first();
  await item.getByLabel("Area shape").selectOption("polygon");
  await item.getByTestId("hotspot-draw-polygon").click();
  const overlay = page.getByTestId("hotspot-edit-overlay");
  await expect(overlay).toHaveAttribute("data-tool", "polygon");
  await expect(overlay.locator(".hotspot-edit-handle.point").first()).toBeVisible({ timeout: 8000 });
  await overlay.scrollIntoViewIfNeeded();
  const sb = await overlay.boundingBox();
  if (!sb) throw new Error("no overlay box");
  const count = () => page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { snapshot: { project: { scenes: Record<string, { steps: any[] }> } } } } }).__VN_EDITOR_STORE__;
    return store.getState().snapshot.project.scenes.rooftop.steps.find((s) => s.type === "hotspots").hotspots[0].area.points.length;
  });
  const before = await count();
  await page.mouse.dblclick(sb.x + sb.width * 0.8, sb.y + sb.height * 0.3);
  await expect(overlay).toHaveAttribute("data-tool", "select");
  await expect.poll(count).toBe(before);
  // Re-entering polygon mode must not swallow the first real click.
  await item.getByTestId("hotspot-draw-polygon").click();
  await expect(overlay).toHaveAttribute("data-tool", "polygon");
  await overlay.scrollIntoViewIfNeeded();
  const sb2 = await overlay.boundingBox();
  if (!sb2) throw new Error("no overlay box after re-entering polygon");
  await page.mouse.click(sb2.x + sb2.width * 0.3, sb2.y + sb2.height * 0.8);
  await expect.poll(count).toBe(before + 1);
});

test("click adds a point after a drag released outside the overlay", async ({ page }) => {
  await addHotspotsStep(page);
  const item = panel(page).locator(".hotspot-item").first();
  await item.getByLabel("Area shape").selectOption("polygon");
  await item.getByTestId("hotspot-draw-polygon").click();
  const overlay = page.getByTestId("hotspot-edit-overlay");
  await expect(overlay).toHaveAttribute("data-tool", "polygon");
  await expect(overlay.locator(".hotspot-edit-handle.point").first()).toBeVisible({ timeout: 8000 });
  await overlay.scrollIntoViewIfNeeded();
  const sb = await overlay.boundingBox();
  const moveHandle = overlay.getByTestId("hotspot-move-handle");
  const mb = await moveHandle.boundingBox();
  if (!sb || !mb) throw new Error("no overlay or move handle");
  const count = () => page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { snapshot: { project: { scenes: Record<string, { steps: any[] }> } } } } }).__VN_EDITOR_STORE__;
    return store.getState().snapshot.project.scenes.rooftop.steps.find((s) => s.type === "hotspots").hotspots[0].area.points.length;
  });
  const before = await count();
  await page.mouse.move(mb.x + mb.width / 2, mb.y + mb.height / 2);
  await page.mouse.down();
  await page.mouse.move(sb.x + sb.width + 60, sb.y + sb.height + 40, { steps: 6 });
  await page.mouse.up();
  await expect.poll(count).toBe(before);
  await page.mouse.click(sb.x + sb.width * 0.3, sb.y + sb.height * 0.8);
  await expect.poll(count).toBe(before + 1);
});

test("single click selects the polygon tool again after double-click finishes a polygon", async ({ page }) => {
  await addHotspotsStep(page);
  const item = panel(page).locator(".hotspot-item").first();
  await item.getByLabel("Area shape").selectOption("polygon");
  await item.getByTestId("hotspot-draw-polygon").click();
  const overlay = page.getByTestId("hotspot-edit-overlay");
  await expect(overlay).toHaveAttribute("data-tool", "polygon");
  await expect(overlay.locator(".hotspot-edit-handle.point").first()).toBeVisible({ timeout: 8000 });
  await overlay.scrollIntoViewIfNeeded();
  const sb = await overlay.boundingBox();
  if (!sb) throw new Error("no overlay box");
  const count = () => page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { snapshot: { project: { scenes: Record<string, { steps: any[] }> } } } } }).__VN_EDITOR_STORE__;
    return store.getState().snapshot.project.scenes.rooftop.steps.find((s) => s.type === "hotspots").hotspots[0].area.points.length;
  });
  const before = await count();
  await page.mouse.dblclick(sb.x + sb.width * 0.8, sb.y + sb.height * 0.3);
  await expect(overlay).toHaveAttribute("data-tool", "select");
  await expect.poll(count).toBe(before);
  // The first single click after finishing must still work.
  await item.getByTestId("hotspot-draw-polygon").click();
  await expect(overlay).toHaveAttribute("data-tool", "polygon");
});
test("view nav arrow switches view, hint/show-all work, once hides, target stamp sets sprite", async ({ page }) => {
  await addHotspotsStep(page);
  const item = panel(page).locator(".hotspot-item").first();
  await item.locator('input[type="checkbox"]').nth(1).check(); // once
  const frame = await waitMockFrame(page);
  await expect(frame.locator('[data-hotspot="hotspot_1"]')).toBeVisible();
  // R8: zones on the stage cover the picture until "Show as player sees".
  await page.getByTestId("hotspot-tool-player").click();
  const layer = frame.locator("#still-hotspots");
  await frame.locator("body").dispatchEvent("keydown", { code: "Space", key: " " });
  await expect(layer).toHaveClass(/show-all/);
  await frame.locator("body").dispatchEvent("keyup", { code: "Space", key: " " });
  await expect(layer).not.toHaveClass(/show-all/);
  await frame.locator(".still-hint-btn").click();
  await expect(frame.locator(".still-hotspot.hint")).toBeVisible();
  await frame.locator('[data-hotspot="hotspot_1"]').click();
  await expect(frame.locator('[data-hotspot="hotspot_1"]')).toBeHidden();

  // Target stamp: pick the visible Anna sprite (back to editing the zones).
  await page.getByTestId("hotspot-tool-player").click();
  await expect(page.getByTestId("hotspot-tool-player")).toHaveAttribute("aria-pressed", "false");
  await item.getByTestId("hotspot-stamp-sprite").click();
  await page.getByTestId("hotspot-stamp-option-anna").click();
  await expect.poll(() => page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { snapshot: { project: { scenes: Record<string, { steps: any[] }> } } } } }).__VN_EDITOR_STORE__;
    return store.getState().snapshot.project.scenes.rooftop.steps.find((s) => s.type === "hotspots").hotspots[0].target;
  })).toEqual({ kind: "sprite", character: "anna" });

  // Views: two views, right nav link on view 1 switches preview away from view 1.
  await panel(page).locator(".hotspots-form").getByRole("button", { name: "Multiple views…" }).click();
  await panel(page).getByTestId("add-hotspot-view").click();
  await page.waitForTimeout(300);
  const view1 = panel(page).getByTestId("hotspot-view-0");
  await view1.getByLabel("Navigation links Right").selectOption("view_2");
  await expect(panel(page).getByTestId("nav-preview-0")).toContainText("→ view_2");
  await expect(frame.locator('.still-nav-arrow[data-nav="right"]')).toBeVisible();
  await frame.locator('.still-nav-arrow[data-nav="right"]').click();
  await expect(frame.locator('.still-nav-arrow[data-nav="right"]')).toHaveCount(0);
});
