import { expect, test, type Page } from "@playwright/test";
import { SETTINGS } from "../src/theme/settingsCatalog";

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
  await expect(page.getByTestId("open-legacy-fields")).toHaveCount(0);
  await expect(page.locator("details.theme-section")).toHaveCount(0);
  await expect(page.locator(".v2-all-settings")).toHaveCount(0);
  await expect(inspector.locator(".issue-focus")).toHaveCount(1);
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "title.decoration.0");
});

// Replaces "…even from the old forms": the v2 panel that is not an
// inspector is All settings; a stage click from there opens the inspector.
test("Clicking an element on stage opens its inspector even from All settings", async ({ page }) => {
  await openScreensDesign(page);
  await page.getByTestId("open-all-settings").click();
  await expect(page.getByTestId("v2-all-settings")).toBeVisible();
  const overlay = page.getByTestId("visual-overlay");
  await expect(overlay).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
  const point = await pointOn(overlay, 0.05, 0.9);
  await page.mouse.click(point.x, point.y);
  await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", "title.background");
  await expect(page.getByTestId("v2-all-settings")).toHaveCount(0);
  await expect(page.getByTestId("inspector-setting-title.background_color")).toBeVisible();
});

test("A requested theme field with an element opens its inspector and highlights the field", async ({ page }) => {
  await openScreensDesign(page);
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    store.getState().focusIssue({ kind: "theme_invalid", field: "title.title_text.font", severity: "warning", message: "probe" });
  });
  const inspector = page.getByTestId("v2-inspector");
  await expect(inspector).toHaveAttribute("data-owner", "title.title");
  await expect(page.getByTestId("open-legacy-fields")).toHaveCount(0);
  await expect(page.locator("details.theme-section")).toHaveCount(0);
  await expect(inspector.locator('[data-setting-path="title.title_text.font"].issue-focus')).toHaveCount(1);
});

test("A requested theme field with no stage element opens All settings at that field, with an empty search", async ({ page }) => {
  await openScreensDesign(page);
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    store.getState().focusIssue({ kind: "theme_invalid", field: "transitions.scene.duration_ms", severity: "warning", message: "probe" });
  });
  await expect(page.getByTestId("v2-all-settings")).toBeVisible();
  await expect(page.getByTestId("open-legacy-fields")).toHaveCount(0);
  await expect(page.locator("details.theme-section")).toHaveCount(0);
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
  await expect(page.getByTestId("open-legacy-fields")).toHaveCount(0);
  await expect(page.locator("details.theme-section")).toHaveCount(0);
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

test("A requested screens field with an element opens its inspector and highlights the row", async ({ page }) => {
  await openScreensDesign(page);
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    store.getState().focusIssue({ kind: "screens_invalid", field: "splash[0].text", severity: "warning", message: "probe" });
  });
  const inspector = page.getByTestId("v2-inspector");
  await expect(inspector).toHaveAttribute("data-owner", "splash.text.studio");
  await expect(inspector.locator('[data-setting-path="splash[].text"].issue-focus')).toHaveCount(1);
  await expect(page.locator(".screens-content")).toHaveCount(0);
  await expect(page.getByTestId("open-legacy-fields")).toHaveCount(0);
  await expect(page.locator("details.theme-section")).toHaveCount(0);
  await expect(page.getByTestId("strip-card-splash")).toHaveClass(/active/);
});

test("The duplicate Title screen picker is gone from Design, All settings and Project", async ({ page }) => {
  await openScreensDesign(page);
  await expect(page.getByTestId("v2-empty-design")).toBeVisible();
  await expect(page.getByLabel("Screen", { exact: true })).toHaveCount(0);
  await page.getByTestId("open-all-settings").click();
  await expect(page.getByTestId("v2-all-settings")).toBeVisible();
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

test("Switching between every inspector owner and back to Title text never leaks rows", async ({ page }) => {
  await openScreensDesign(page);
  const owners = Array.from(new Set(
    SETTINGS.map((setting) => setting.owner)
      .filter((owner): owner is string => Boolean(owner))
      .map((owner) => owner.replace(/\*/g, "default").replace(/\[\]/g, "[0]")),
  )).sort();
  const result = await page.evaluate(async (list: string[]) => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    const state = store.getState();
    const tick = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const count = () => ({
      groups: document.querySelectorAll(".v2-inspector .v2-inspector-group").length,
      rows: document.querySelectorAll(".v2-inspector [data-setting-path]").length,
    });
    state.setVisualSelectedId("title.title");
    await tick();
    const baseline = count();
    const leaked: { owner: string; back: { groups: number; rows: number }; first: { groups: number; rows: number } }[] = [];
    for (const owner of list) {
      state.setVisualSelectedId(owner);
      await tick();
      const first = count();
      state.setVisualSelectedId("title.title");
      await tick();
      const back = count();
      if (back.groups !== baseline.groups || back.rows !== baseline.rows) leaked.push({ owner, first, back });
    }
    return { owners: list.length, baseline, leaked };
  }, owners);
  expect(result.owners).toBeGreaterThan(30);
  expect(result.baseline.rows).toBeGreaterThan(0);
  expect(result.leaked).toEqual([]);
});

test("All settings keep unique rows across repeated group names and searches", async ({ page }) => {
  await openScreensDesign(page);
  const owners = ["game.dialogue.adv.text", "game.quick.drawer", "game.hotspots.overlay", "title.title"];
  for (const owner of owners) {
    await page.evaluate((id) => {
      const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
      store.getState().setVisualSelectedId(id);
    }, owner);
    await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", owner);
    await page.getByTestId("open-all-settings").click();
    await expect(page.getByTestId("v2-all-settings")).toBeVisible();
    const count = () => page.evaluate(() => {
      const paths = Array.from(document.querySelectorAll<HTMLElement>(".v2-all-settings [data-setting-path]"))
        .map((node) => node.dataset.settingPath ?? "");
      const wraps = document.querySelectorAll(".v2-all-row-wrap").length;
      return { wraps, duplicates: paths.length - new Set(paths).size };
    });
    const baseline = await count();
    expect(baseline.wraps, owner).toBeGreaterThan(0);
    expect(baseline.duplicates, owner).toBe(0);
    for (const query of ["size", "colour", "border"]) {
      await page.getByTestId("all-settings-search").fill(query);
      const result = await count();
      expect(result.duplicates, `${owner} ${query}`).toBe(0);
    }
    await page.getByTestId("all-settings-search").fill("");
    const back = await count();
    expect(back, owner).toEqual(baseline);
    await page.getByTestId("close-all-settings").click();
    await expect(page.getByTestId("v2-inspector")).toBeVisible();
  }
});

test("Focusing a picture-detail field focuses an enabled control, not the disabled minus button", async ({ page }) => {
  await openScreensDesign(page);
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    store.getState().focusIssue({ kind: "theme_invalid", field: "title.button.normal.slice.scale", severity: "warning", message: "probe" });
  });
  const row = page.locator('[data-setting-path="title.button.normal.slice.scale"]');
  await expect(row).toBeVisible();
  await expect(row).toHaveClass(/issue-focus/);
  await expect(row.locator(":focus")).toHaveCount(1);
  await expect.poll(() => row.locator(":focus").evaluate((node) => (node as HTMLButtonElement).disabled ?? false)).toBe(false);
});

test("An add-element notice follows a language switch", async ({ page }) => {
  await openScreensDesign(page);
  await page.getByTestId("palette-add-title_decoration").click();
  await expect(page.locator(".notice")).toContainText("Element added — Ctrl+Z undoes it");
  await page.getByTestId("language-switch").selectOption("ru");
  await expect(page.locator(".notice")).toContainText("Элемент добавлен — Ctrl+Z отменит это");
});

test("Caption outline color and thickness both create a full outline from null (ru, 1280)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await openScreensDesign(page);
  await page.getByTestId("language-switch").selectOption("ru");
  const resetOutlineToNull = () =>
    page.evaluate(() => {
      const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
      const state = store.getState();
      const theme = structuredClone(state.snapshot.theme);
      theme.captions = { ...(theme.captions ?? {}), styles: { ...(theme.captions?.styles ?? {}), default: {} } };
      state.updateTheme(theme);
      state.setVisualSelectedId("game.caption.default");
    });
  const outline = () =>
    page.evaluate(() => {
      const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
      return store.getState().snapshot.theme?.captions?.styles?.default?.outline ?? null;
    });
  await resetOutlineToNull();
  const inspector = page.getByTestId("v2-inspector");
  await expect(inspector).toHaveAttribute("data-owner", "game.caption.default");
  const outlineRow = inspector.locator(".v2-setting-row").filter({ hasText: "Обводка" }).first();
  await expect(outlineRow).toContainText("Обводка");
  // Thickness is always numeric, even when outline is null; empty means 0 px.
  await expect(outlineRow.locator('input[type="range"]')).toHaveCount(1);
  const thickness = outlineRow.locator('input[type="number"]');
  await expect(thickness).toHaveValue("0");
  await thickness.fill("5");
  await thickness.press("Enter");
  await expect.poll(outline).toEqual({ color: "#000000", width: 5 });
  await expect(outlineRow.locator('input[type="number"]')).toHaveValue("5");

  // Setting colour from null creates the full default outline too.
  await resetOutlineToNull();
  await expect(outlineRow.locator('input[type="number"]')).toHaveValue("0");
  const color = outlineRow.locator('input[type="color"]');
  await color.evaluate((input: HTMLInputElement) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    set.call(input, "#00ff00");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect.poll(outline).toEqual({ color: "#00ff00", width: 2 });
  await expect(outlineRow.locator('input[type="number"]')).toHaveValue("2");

  // Resetting the outline removes it and clears the changed dot.
  await expect(outlineRow).toHaveClass(/changed/);
  // Hover the row first so its hover styling settles before clicking Reset.
  await outlineRow.hover();
  await page.waitForTimeout(100);
  await outlineRow.getByRole("button", { name: "Сбросить" }).click();
  await expect.poll(outline).toBeNull();
  await expect(outlineRow).not.toHaveClass(/changed/);
  await expect(outlineRow.locator('input[type="number"]')).toHaveValue("0");

  // Resetting a shadow shift or softness keeps the colour and the other field.
  const shadow = () =>
    page.evaluate(() => {
      const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
      return store.getState().snapshot.theme?.captions?.styles?.default?.shadow ?? null;
    });
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    const state = store.getState();
    const theme = structuredClone(state.snapshot.theme);
    theme.captions.styles.default = { shadow: { color: "#123456", offset_x: 4, offset_y: 5, blur: 7 } };
    state.updateTheme(theme);
  });
  const offsetRow = inspector.locator(".v2-setting-row").filter({ hasText: "Сдвиг" }).first();
  await offsetRow.hover();
  await offsetRow.getByRole("button", { name: "Сбросить" }).click();
  await expect.poll(shadow).toEqual({ color: "#123456", offset_x: 0, offset_y: 2, blur: 7 });
  const blurRow = inspector.locator(".v2-setting-row").filter({ hasText: "Мягкость" }).first();
  await blurRow.hover();
  await blurRow.getByRole("button", { name: "Сбросить" }).click();
  await expect.poll(shadow).toEqual({ color: "#123456", offset_x: 0, offset_y: 2, blur: 2 });

  // Resetting the shadow colour removes the optional shadow block entirely.
  const shadowRow = inspector.locator(".v2-setting-row").filter({ hasText: "Цвет тени" }).first();
  await expect(shadowRow).toHaveClass(/changed/);
  await shadowRow.hover();
  await page.waitForTimeout(100);
  await shadowRow.getByRole("button", { name: "Сбросить" }).click();
  await expect.poll(shadow).toBeNull();

  // Wrapped alignment buttons fit their Russian labels at 1280.
  const align = inspector.locator('.v2-setting-row [role="radiogroup"]').filter({ hasText: "По центру" });
  await expect(align).toBeVisible();
  for (const label of ["Слева", "По центру", "Справа"]) {
    const button = align.getByRole("radio", { name: label });
    const fits = await button.evaluate((node) => node.scrollWidth <= node.clientWidth + 1);
    expect(fits, label).toBe(true);
  }

  // settings_art switch stays compact and toggles in All settings.
  await page.getByTestId("open-all-settings").click();
  await expect(page.getByTestId("v2-all-settings")).toBeVisible();
  await page.getByTestId("all-settings-search").fill("Эти картинки");
  const artRow = page.locator(".v2-all-settings .v2-setting-row").filter({ hasText: "Эти картинки и в «Настройках»" });
  const toggle = artRow.getByRole("switch");
  const box = await toggle.boundingBox();
  expect(box?.width ?? 0).toBeLessThanOrEqual(34);
  expect(box?.height ?? 0).toBeLessThanOrEqual(20);
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
});
