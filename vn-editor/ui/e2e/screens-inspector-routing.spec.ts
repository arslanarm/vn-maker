import { expect, test, type Page } from "@playwright/test";

async function openDemo(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
}

async function openScreensDesign(page: Page) {
  await openDemo(page);
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await expect(page.getByTestId("v2-design-panel")).toBeVisible();
}

async function pointOn(overlay: ReturnType<Page["getByTestId"]>, fx: number, fy: number) {
  const box = await overlay.boundingBox();
  if (!box) throw new Error("visual overlay has no box");
  return { x: box.x + box.width * fx, y: box.y + box.height * fy };
}

test("Add element -> Decoration opens its inspector, not the old theme forms", async ({ page }) => {
  await openScreensDesign(page);
  await page.getByTestId("palette-add-title_decoration").click();
  const inspector = page.getByTestId("v2-inspector");
  await expect(inspector).toHaveAttribute("data-owner", "title.decoration.0");
  await expect(page.locator(".theme-forms")).toHaveCount(0);
  await expect(page.locator(".v2-all-settings")).toHaveCount(0);
  await expect(inspector.locator(".issue-focus")).toHaveCount(1);
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "title.decoration.0");
});

test("Clicking an element on stage opens its inspector even from the old forms", async ({ page }) => {
  await openScreensDesign(page);
  await page.getByTestId("open-legacy-fields").click();
  await expect(page.locator(".theme-forms")).toBeVisible();
  const overlay = page.getByTestId("visual-overlay");
  await expect(overlay).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
  const point = await pointOn(overlay, 0.05, 0.9);
  await page.mouse.click(point.x, point.y);
  await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", "title.background");
  await expect(page.locator(".theme-forms")).toHaveCount(0);
  await expect(page.locator(".v2-inspector .issue-focus")).toHaveCount(1);
});

test("A requested theme field with an element opens its inspector and highlights the field", async ({ page }) => {
  await openScreensDesign(page);
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    store.getState().focusIssue({ kind: "theme_invalid", field: "title.title_text.font", severity: "warning", message: "probe" });
  });
  const inspector = page.getByTestId("v2-inspector");
  await expect(inspector).toHaveAttribute("data-owner", "title.title");
  await expect(page.locator(".theme-forms")).toHaveCount(0);
  await expect(inspector.locator('[data-setting-path="title.title_text.font"].issue-focus')).toHaveCount(1);
});

test("A requested theme field with no stage element opens All settings at that field, with an empty search", async ({ page }) => {
  await openScreensDesign(page);
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    store.getState().focusIssue({ kind: "theme_invalid", field: "transitions.scene.duration_ms", severity: "warning", message: "probe" });
  });
  await expect(page.getByTestId("v2-all-settings")).toBeVisible();
  await expect(page.locator(".theme-forms")).toHaveCount(0);
  await expect(page.getByTestId("all-settings-search")).toHaveValue("");
  const row = page.locator('.v2-all-settings [data-setting-path="transitions.scene.duration_ms"]');
  await expect(row).toBeVisible();
  await expect(row).toHaveClass(/issue-focus/);
  await expect(row.locator("input:focus")).toHaveCount(1);
});

test("A requested theme field that is not a main inspector row opens All settings at that field", async ({ page }) => {
  await openScreensDesign(page);
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    store.getState().focusIssue({ kind: "theme_invalid", field: "title.button.hover.image", severity: "warning", message: "probe" });
  });
  await expect(page.getByTestId("v2-all-settings")).toBeVisible();
  await expect(page.locator(".theme-forms")).toHaveCount(0);
  await expect(page.getByTestId("all-settings-search")).toHaveValue("");
  const row = page.locator('.v2-all-settings [data-setting-path="title.button.hover.image"]');
  await expect(row).toBeVisible();
  await expect(row).toHaveClass(/issue-focus/);
  await expect(row.locator(":focus")).toHaveCount(1);
  const inView = await row.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const panel = element.closest(".v2-all-settings")!.getBoundingClientRect();
    return rect.top >= panel.top && rect.bottom <= panel.bottom;
  });
  expect(inView).toBe(true);
  await expect.poll(() =>
    page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { visualSelectedId: string | null } } })
      .__VN_EDITOR_STORE__.getState().visualSelectedId),
  ).toBe("title.buttons");
});

test("The duplicate Title screen picker is gone from the old forms and Project", async ({ page }) => {
  await openScreensDesign(page);
  await page.getByTestId("open-legacy-fields").click();
  await expect(page.locator(".theme-forms")).toBeVisible();
  await expect(page.getByLabel("Screen", { exact: true })).toHaveCount(0);
  await expect(page.getByTestId("strip-card-title")).toBeVisible();
  await page.getByRole("button", { name: "Project", exact: true }).click();
  await expect(page.getByTestId("v2-stage")).toBeVisible();
  await expect(page.getByLabel("Screen", { exact: true })).toHaveCount(0);
  await expect(page.locator(".v2-strip .v2-strip-card")).toHaveCount(10);
});


test("Focusing All settings fields never scrolls the app shell at 1280 or 1440", async ({ page }) => {
  for (const [width, height] of [[1280, 720], [1440, 900]] as const) {
    for (const field of ["title.button.hover.image", "transitions.scene.duration_ms"]) {
      await page.setViewportSize({ width, height });
      await page.goto("/");
      await page.getByRole("button", { name: "Open demo project" }).click();
      await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
      await page.getByRole("button", { name: "Screens", exact: true }).click();
      await expect(page.getByTestId("v2-design-panel")).toBeVisible();
      await page.evaluate((f) => {
        const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
        store.getState().focusIssue({ kind: "theme_invalid", field: f, severity: "warning", message: "probe" });
      }, field);
      await expect(page.getByTestId("v2-all-settings")).toBeVisible();
      await expect(page.locator(".v2-all-settings .issue-focus")).toHaveCount(1);
      const shell = await page.evaluate(() => {
        const app = document.querySelector<HTMLElement>(".v2-shell")!;
        const header = document.querySelector<HTMLElement>(".v2-shell header, header")!;
        return { scrollTop: app.scrollTop, headerTop: header.getBoundingClientRect().top };
      });
      expect(shell, `${width} ${field}`).toEqual({ scrollTop: 0, headerTop: 0 });
    }
  }
});
