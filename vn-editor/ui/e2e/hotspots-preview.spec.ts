import { expect, test, type Frame } from "@playwright/test";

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
  await page.getByRole("button", { name: /Rooftop/ }).click();
  await page.locator(".add-step select").selectOption("hotspots");
  await page.getByRole("button", { name: "Add step" }).click();
  await page.getByTestId("add-hotspot-hotspots").click();
}

test("draw rect on preview, aspect switch keeps normalized coords, numeric fields sync", async ({ page }) => {
  await addHotspotsStep(page);
  const item = page.locator(".hotspot-item").first();
  await item.getByTestId("hotspot-draw-rect").click();
  const frame = await waitMockFrame(page);
  await expect(frame.locator(".still-hotspot.selected")).toBeVisible({ timeout: 5000 });
  const box = await frame.locator("#still-scene").boundingBox();
  if (!box) throw new Error("no scene box");
  await frame.locator("#still-scene").evaluate((el) => {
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
  const styleLeft = await mockFrame(page).locator('[data-hotspot="hotspot_1"]').evaluate((el) => (el as HTMLElement).style.left);
  expect(styleLeft).toBe(`${area.x * 100}%`);
});

test("drag polygon point, add points, enforce 64-point limit", async ({ page }) => {
  await addHotspotsStep(page);
  const item = page.locator(".hotspot-item").first();
  await item.getByLabel("Area shape").selectOption("polygon");
  await item.getByTestId("hotspot-draw-polygon").click();
  const frame = await waitMockFrame(page);
  const handle = frame.locator('.still-hotspot-point[data-point="0"]');
  await expect(handle).toBeVisible({ timeout: 8000 });
  const sb = await frame.locator("#still-scene").boundingBox();
  if (!sb) throw new Error("no scene");
  await handle.evaluate((el) => {
    const scene = document.getElementById("still-scene")!;
    const r = scene.getBoundingClientRect();
    const h = el.getBoundingClientRect();
    const pt = (fx: number, fy: number, target: EventTarget) => ({ clientX: target === el ? h.left + h.width / 2 : r.left + r.width * fx, clientY: target === el ? h.top + h.height / 2 : r.top + r.height * fy, bubbles: true, pointerId: 1 });
    el.dispatchEvent(new PointerEvent("pointerdown", pt(0, 0, el)));
    window.dispatchEvent(new PointerEvent("pointermove", pt(0.6, 0.6, window)));
    window.dispatchEvent(new PointerEvent("pointerup", pt(0.6, 0.6, window)));
  });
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
  // Click on empty background adds a point while polygon tool is active.
  await frame.locator("#still-scene").evaluate((el) => {
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new MouseEvent("click", { clientX: r.left + r.width * 0.3, clientY: r.top + r.height * 0.8, bubbles: true }));
  });
  await expect.poll(async () => (await item.locator(".hotspot-points .row").count())).toBe(4);
  const add = item.getByTestId("hotspot-add-point");
  for (let i = 0; i < 60; i += 1) await add.click();
  await expect(add).toBeDisabled();
  await expect(add).toContainText("64/64");
});

test("view nav arrow switches view, hint/show-all work, once hides, target stamp sets sprite", async ({ page }) => {
  await addHotspotsStep(page);
  const item = page.locator(".hotspot-item").first();
  await item.locator('input[type="checkbox"]').nth(1).check(); // once
  const frame = await waitMockFrame(page);
  await expect(frame.locator('[data-hotspot="hotspot_1"]')).toBeVisible();
  const layer = frame.locator("#still-hotspots");
  await frame.locator("body").dispatchEvent("keydown", { code: "Space", key: " " });
  await expect(layer).toHaveClass(/show-all/);
  await frame.locator("body").dispatchEvent("keyup", { code: "Space", key: " " });
  await expect(layer).not.toHaveClass(/show-all/);
  await frame.locator(".still-hint-btn").click();
  await expect(frame.locator(".still-hotspot.hint")).toBeVisible();
  await frame.locator('[data-hotspot="hotspot_1"]').click();
  await expect(frame.locator('[data-hotspot="hotspot_1"]')).toBeHidden();

  // Target stamp: pick the visible Anna sprite.
  await item.getByTestId("hotspot-stamp-sprite").click();
  await expect(frame.locator(".still-hotspot.selected")).toBeVisible({ timeout: 5000 });
  await page.waitForTimeout(150);
  await frame.locator('.still-sprite[data-character="anna"]').click();
  await expect.poll(() => page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { snapshot: { project: { scenes: Record<string, { steps: any[] }> } } } } }).__VN_EDITOR_STORE__;
    return store.getState().snapshot.project.scenes.rooftop.steps.find((s) => s.type === "hotspots").hotspots[0].target;
  })).toEqual({ kind: "sprite", character: "anna" });

  // Views: two views, right nav link on view 1 switches preview away from view 1.
  await page.locator(".hotspots-form").getByRole("button", { name: "Multiple views…" }).click();
  await page.getByTestId("add-hotspot-view").click();
  await page.waitForTimeout(300);
  const view1 = page.getByTestId("hotspot-view-0");
  await view1.getByLabel("Navigation links Right").selectOption("view_2");
  await expect(page.getByTestId("nav-preview-0")).toContainText("→ view_2");
  await expect(frame.locator('.still-nav-arrow[data-nav="right"]')).toBeVisible();
  await frame.locator('.still-nav-arrow[data-nav="right"]').click();
  await expect(frame.locator('.still-nav-arrow[data-nav="right"]')).toHaveCount(0);
});
