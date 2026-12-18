import { expect, test } from "@playwright/test";

test("Shell error banner from a failing structured API call shows plain text and real code/raw in Details", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: any }).__VN_EDITOR_STORE__;
    const s = store.getState();
    s.mutateProject((p: any) => ({ ...p, meta: { ...p.meta, title: "Dirty title" } }));
    const api = s.api;
    store.setState({ api: { ...api, async projectSave() { throw { code: "io.save", params: {}, message: "raw backend failure", details: "disk full at /tmp/raw" }; } } });
  });
  await page.locator("header").getByRole("button", { name: "Save", exact: true }).click();
  const banner = page.locator(".v2-banners .error");
  await expect(banner).toBeVisible();
  const main = await banner.evaluate((el) => { const c = el.cloneNode(true) as HTMLElement; c.querySelectorAll("details").forEach((d) => d.remove()); return c.textContent ?? ""; });
  expect(main).not.toContain("raw backend failure");
  const fold = banner.getByTestId("details-fold");
  await expect(fold).toBeVisible();
  await expect(fold).not.toHaveAttribute("open", "");
  await expect(fold.getByTestId("details-text")).toContainText("code: io.save");
  await expect(fold.getByTestId("details-text")).toContainText("raw: disk full at /tmp/raw");
});

test("Export validation error: closed fold with code, en↔ru re-render, Open Problems opens Problems", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: any }).__VN_EDITOR_STORE__;
    const api = store.getState().api;
    store.setState({ api: { ...api, async exportProject() { throw { code: "export.validation", params: { count: 2 }, message: "raw export stack" }; } } });
  });
  await page.locator("header").getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("button", { name: "Choose folder…" }).click();
  const primary = page.locator(".v2-export-foot .primary");
  await primary.click();
  const error = page.getByTestId("export-error");
  await expect(error).toBeVisible();
  const fold = error.getByTestId("details-fold");
  await expect(fold).toBeVisible();
  await expect(fold).not.toHaveAttribute("open", "");
  const message = error.locator("span").first();
  await expect(message).not.toContainText("raw export stack");
  await expect(message).toContainText("The game can’t be exported yet");
  await fold.locator("summary").click();
  await expect(fold).toHaveAttribute("open", "");
  await expect(fold.getByTestId("details-text")).toContainText("code: export.validation");

  await page.getByTestId("language-switch").selectOption("ru");
  await expect(message).toContainText("Игру пока нельзя экспортировать");
  await expect(fold.locator("summary")).toHaveText("Подробности для сообщения об ошибке");
  await expect(fold.getByTestId("details-text")).toContainText("code: export.validation");
  await error.getByRole("button", { name: "Открыть проблемы" }).click();
  await expect(page.getByTestId("problems-panel")).toBeVisible();
  await expect(page.getByTestId("problems-panel").getByRole("heading", { name: "Проблемы" })).toBeVisible();
});

test("Shell banner keeps the source error: en↔ru re-renders text, repair button and fold; the button lands on the field", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  await page.evaluate(async () => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: any }).__VN_EDITOR_STORE__;
    const api = store.getState().api;
    store.setState({ api: { ...api, async previewStart() {
      throw { code: "preview.start", target: { kind: "project_field", field: "start_scene" }, raw: "unknown scene \"gone\"", message: "Cannot start preview: raw" };
    } } });
    await store.getState().startPreview();
  });
  const banner = page.locator(".v2-banners .error");
  await expect(banner).toBeVisible();
  const message = banner.locator(".error-notice-message");
  await expect(message).toContainText("The preview couldn’t start");
  await expect(message).not.toContainText("Cannot start preview");
  const action = banner.getByTestId("error-banner-action");
  await expect(action).toHaveText("Open Project → Start scene");
  // Order: text · action · Details · Dismiss.
  const order = await banner.evaluate((el) => Array.from(el.children).map((child) =>
    child.classList.contains("error-notice-message") ? "text"
      : child.getAttribute("data-testid") === "error-banner-action" ? "action"
      : child.tagName === "DETAILS" ? "details" : child.textContent));
  expect(order).toEqual(["text", "action", "details", "Dismiss"]);
  const fold = banner.getByTestId("details-fold");
  await expect(fold).not.toHaveAttribute("open", "");
  await fold.locator("summary").click();
  await expect(fold.getByTestId("details-text")).toContainText("code: preview.start");

  await page.getByTestId("language-switch").selectOption("ru");
  await expect(message).toContainText("Превью не запустилось");
  await expect(action).toHaveText("Открыть «Проект» → «Стартовая сцена»");
  await expect(fold).toHaveAttribute("open", "");
  await expect(fold.locator("summary")).toHaveText("Подробности для сообщения об ошибке");
  await expect(fold.getByTestId("details-text")).toContainText("code: preview.start");
  await expect(banner.getByRole("button", { name: "Скрыть" })).toBeVisible();

  await action.click();
  await expect(page.locator('[data-project-field="start_scene"]')).toBeFocused();
});

test("Save failure banner re-renders in Russian with its fold kept", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: any }).__VN_EDITOR_STORE__;
    const s = store.getState();
    s.mutateProject((p: any) => ({ ...p, meta: { ...p.meta, title: "Dirty title" } }));
    store.setState({ api: { ...s.api, async projectSave() { throw { code: "io.save", params: {}, message: "raw backend failure", details: "disk full at /tmp/raw" }; } } });
  });
  await page.locator("header").getByRole("button", { name: "Save", exact: true }).click();
  const banner = page.locator(".v2-banners .error");
  await expect(banner.locator(".error-notice-message")).toContainText("The project couldn’t be saved");
  await page.getByTestId("language-switch").selectOption("ru");
  await expect(banner.locator(".error-notice-message")).toContainText("Проект не удалось сохранить");
  await expect(banner.getByTestId("details-fold")).toBeVisible();
  await expect(banner.getByTestId("details-fold")).not.toHaveAttribute("open", "");
});

test("Welcome error renders the source error and re-renders on en↔ru", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Make a visual novel" })).toBeVisible();
  await page.evaluate(() => {
    // The store holds what openPath stores on a failed open: the source error, not a string.
    const store = (window as unknown as { __VN_EDITOR_STORE__: any }).__VN_EDITOR_STORE__;
    store.setState({
      error: "stale English snapshot",
      errorSource: { kind: "api", error: { code: "io.open", params: {}, message: "raw open failure", raw: "EACCES /raw/path" } },
    });
  });
  const error = page.locator(".v2-welcome .error");
  await expect(error.locator(".error-notice-message")).toContainText("The project folder couldn’t be opened");
  await expect(error).not.toContainText("raw open failure");
  const fold = error.getByTestId("details-fold");
  await expect(fold).not.toHaveAttribute("open", "");
  await page.getByTestId("language-switch").selectOption("ru");
  await expect(error.locator(".error-notice-message")).toContainText("Папку проекта не удалось открыть");
  await fold.locator("summary").click();
  await expect(fold.getByTestId("details-text")).toContainText("code: io.open");
});

test("Library import of a wrong-type file: plain text without path, fold opens with code", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.getByRole("button", { name: "Pictures", exact: true }).click();
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByRole("menuitem", { name: "Import files…", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Import assets" });
  await dialog.getByLabel("Files").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  const report = dialog.locator(".notice[role=\"status\"]");
  const row = report.locator("li").first();
  await expect(row).toContainText("“notes.txt” isn’t");
  await expect(row).not.toContainText("is not a image file");
  await expect(row).not.toContainText("asset.import");
  const fold = report.getByTestId("details-fold");
  await expect(fold).not.toHaveAttribute("open", "");
  await fold.locator("summary").click();
  await expect(fold.getByTestId("details-text")).toContainText("code: asset.import");
  await expect(fold.getByTestId("details-text")).toContainText("asset.import.not_kind");
  await expect(fold.getByTestId("details-text")).toContainText("notes.txt");
});


test("Preview and action banners stack in one equal-width column, preview first; Dismiss is 13px/26px", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: any }).__VN_EDITOR_STORE__;
    const s = store.getState();
    store.setState({ api: { ...s.api,
      async previewStill() { throw { code: "preview.validation", params: { count: 1 }, message: "raw preview failure" }; },
      async projectSave() { throw { code: "io.save", params: {}, message: "raw save failure" }; },
    } });
    // A screens change goes through previewStill (not the hot-swap path), so
    // the stubbed preview error reaches the banner.
    s.patchScreens((screens: any) => ({
      ...screens,
      help: [...(screens?.help ?? []), { id: "banner-test", title: "Banner", rows: [{ keys: "B", action: "Banner row" }] }],
    }));
    s.mutateProject((p: any) => ({ ...p, meta: { ...p.meta, title: "Dirty for banner" } }));
    // A project-only edit is hot-swapped into a loaded preview without a new
    // still; a screens edit always asks for one, so the failing previewStill
    // runs whether or not the first still had loaded yet.
    const screens = store.getState().snapshot.screens;
    s.updateScreens({ ...screens, splash: screens.splash.map((entry: any, i: number) => (i === 0 ? { ...entry, text: `${entry.text}!` } : entry)) });
  });
  const preview = page.getByTestId("preview-error");
  await expect(preview).toBeVisible({ timeout: 15_000 });
  await page.locator("header").getByRole("button", { name: "Save", exact: true }).click();
  const save = page.getByTestId("error-banner");
  await expect(save).toBeVisible({ timeout: 15_000 });
  const layout = await page.locator(".v2-banners").evaluate((container) => {
    const previewBox = container.querySelector('[data-testid="preview-error"]')!.getBoundingClientRect();
    const saveBox = container.querySelector('[data-testid="error-banner"]')!.getBoundingClientRect();
    const stage = document.querySelector('[data-testid="v2-stage"]')!.getBoundingClientRect();
    const dismiss = container.querySelector('[data-testid="error-banner"] button:last-child')!;
    const dismissStyle = getComputedStyle(dismiss);
    const action = container.querySelector('[data-testid="error-banner"] button')!;
    const actionStyle = getComputedStyle(action);
    const style = getComputedStyle(container);
    return {
      column: style.flexDirection,
      gap: style.rowGap,
      previewTop: previewBox.top,
      saveTop: saveBox.top,
      sameWidth: Math.abs(previewBox.width - saveBox.width) < 1,
      stageWidth: stage.width,
      bannerWidth: saveBox.width,
      sameLeft: Math.abs(previewBox.left - saveBox.left) < 1,
      dismissFont: dismissStyle.fontSize,
      actionFont: actionStyle.fontSize,
      dismissHeight: dismissBoxHeight(dismiss),
    };
    function dismissBoxHeight(el: Element) { return el.getBoundingClientRect().height; }
  });
  expect(layout.column).toBe("column");
  expect(layout.gap).toBe("8px");
  expect(layout.saveTop).toBeGreaterThan(layout.previewTop);
  expect(layout.sameWidth).toBe(true);
  expect(layout.sameLeft).toBe(true);
  expect(Math.abs(layout.bannerWidth - (layout.stageWidth - 16))).toBeLessThan(1.5);
  expect(layout.dismissFont).toBe("13px");
  expect(layout.actionFont).toBe("13px");
  expect(layout.dismissHeight).toBe(26);
});
