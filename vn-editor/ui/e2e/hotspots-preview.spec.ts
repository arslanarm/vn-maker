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

async function addHotspotsStep(page: import("@playwright/test").Page, withZone = true) {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await addStep(page, "hotspots");
  if (withZone) await panel(page).getByTestId("add-hotspot-hotspots").click();
}

test("draw rect on preview, aspect switch keeps normalized coords, numeric fields sync", async ({ page }) => {
  await addHotspotsStep(page, false);
  // The stage toolbar's Rectangle draws the first zone.
  await page.getByTestId("hotspot-tool-rect").click();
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
  // The «Position and size» fold shows the same values in %.
  await panel(page).getByTestId("hotspot-points").locator("summary").click();
  await expect(panel(page).locator('[data-issue-field$=".area.x"] input')).toHaveValue(String(Math.round(area.x * 1000) / 10));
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

test("drag a free shape's point, add points in the fold, enforce 64-point limit", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await addStep(page, "hotspots");
  const overlay = page.getByTestId("hotspot-edit-overlay");
  await overlay.scrollIntoViewIfNeeded();
  const sb = await overlay.boundingBox();
  if (!sb) throw new Error("no overlay box");
  // Draw a free shape with the stage toolbar; the new zone is chosen.
  await page.getByTestId("hotspot-tool-free").click();
  const cx = sb.x + sb.width * 0.3;
  const cy = sb.y + sb.height * 0.4;
  await page.mouse.move(cx, cy - 60);
  await page.mouse.down();
  for (const [dx, dy] of [[60, -30], [90, 20], [60, 70], [0, 80], [-60, 40], [-60, -20]]) await page.mouse.move(cx + dx, cy + dy, { steps: 4 });
  await page.mouse.up();
  const item = panel(page).getByTestId("hotspot-fields");
  await expect(overlay).toHaveAttribute("data-tool", "select");
  type P = { x: number; y: number };
  const points = () => page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { snapshot: { project: { scenes: Record<string, { steps: any[] }> } } } } }).__VN_EDITOR_STORE__;
    return store.getState().snapshot.project.scenes.rooftop.steps.find((s) => s.type === "hotspots").hotspots[0].area.points as P[];
  });
  await expect(overlay.locator(".hotspot-edit-handle.point").first()).toBeVisible({ timeout: 8000 });
  const start = await points();
  const beforePoints = start.length;
  // The right-most point, away from the move handle at the top.
  const right = start.reduce((best, p, i) => (p.x > start[best].x ? i : best), 0);
  const hb = await overlay.locator(`.hotspot-edit-handle.point[data-point="${right}"]`).boundingBox();
  if (!hb) throw new Error("no handles");
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(sb.x + sb.width * 0.7, sb.y + sb.height * 0.6, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await points())[right].x).toBeGreaterThan(0.6);
  await expect.poll(async () => (await points()).length).toBe(beforePoints);
  // «Points (N)» lists them in %; «+ Point» adds up to 64.
  const fold = item.getByTestId("hotspot-points");
  await expect(fold.locator("summary")).toHaveText(`Points (${beforePoints})`);
  await fold.locator("summary").click();
  await expect(fold.locator('[data-testid^="hotspot-point-"]')).toHaveCount(beforePoints);
  await expect(fold).toContainText("Arrows: 1 %, with Shift — 10 %");
  const add = item.getByTestId("hotspot-add-point");
  for (let i = beforePoints; i < 64; i += 1) await add.click();
  await expect(add).toBeDisabled();
  await expect(add).toContainText("64/64");
  await expect(fold.locator("summary")).toHaveText("Points (64)");
  // Alt-click removes a polygon vertex (until 3 remain).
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
});

test("view nav arrow switches view, hint/show-all work, once hides, «Around Anna» makes a zone on the sprite", async ({ page }) => {
  await addHotspotsStep(page);
  const item = panel(page).getByTestId("hotspot-fields");
  await item.getByRole("switch", { name: "Once" }).click();
  await expect.poll(() => page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { snapshot: { project: { scenes: Record<string, { steps: any[] }> } } } } }).__VN_EDITOR_STORE__;
    return store.getState().snapshot.project.scenes.rooftop.steps.find((s) => s.type === "hotspots").hotspots[0].once;
  })).toBe(true);
  const frame = await waitMockFrame(page);
  await expect(frame.locator('[data-hotspot="hotspot_1"]')).toBeVisible();
  // R8: zones on the stage cover the picture until "Show as player sees".
  await page.getByTestId("hotspot-tool-player").click();
  // The player has the "Once" edit before the zone is clicked: a later still
  // would draw the zone again (#3wk99z9q).
  await expect(page.getByTestId("preview-frame")).toHaveAttribute("data-still-settled", "1");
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
  await page.getByTestId("hotspot-tool-around-anna").click();
  await expect.poll(() => page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { snapshot: { project: { scenes: Record<string, { steps: any[] }> } } } } }).__VN_EDITOR_STORE__;
    return store.getState().snapshot.project.scenes.rooftop.steps.find((s) => s.type === "hotspots").hotspots[1].target;
  })).toEqual({ kind: "sprite", character: "anna" });
  // The stage names it with the character it is around.
  await expect(page.getByTestId("hotspot-zone-1")).toHaveAttribute("aria-label", /Zone 2 \((Anna|Анна)\)/);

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
