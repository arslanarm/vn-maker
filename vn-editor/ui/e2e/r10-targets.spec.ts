import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
});

test("requested project field opens Project, focuses and highlights the field, then clears the request", async ({ page }) => {
  await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.setState({ tab: "project", requestedProjectField: "title" }));
  const field = page.locator('[data-project-field="title"]');
  await expect(field).toBeFocused();
  await expect(field).toHaveClass(/issue-focus/);
  expect(await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().requestedProjectField)).toBeNull();
});

test("requested theme reset opens Design, focuses the reset-all control without changing the theme", async ({ page }) => {
  const before = await page.evaluate(() => JSON.stringify((window as any).__VN_EDITOR_STORE__.getState().theme));
  await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.setState({ tab: "theme", requestedThemeReset: true }));
  const reset = page.locator("[data-theme-reset]");
  await expect(reset).toBeFocused();
  await expect(reset).toHaveClass(/issue-focus/);
  expect(await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().requestedThemeReset)).toBe(false);
  expect(await page.evaluate(() => JSON.stringify((window as any).__VN_EDITOR_STORE__.getState().theme))).toBe(before);
});

test("requested asset opens Library and the file detail panel for that file", async ({ page }) => {
  const path = await page.evaluate(() => {
    const store = (window as any).__VN_EDITOR_STORE__;
    const asset = store.getState().snapshot.assets.find((a: any) => a.path.includes("anna"));
    store.setState({ tab: "library", libraryTab: "characters", requestedAsset: asset.path });
    return asset.path as string;
  });
  await expect(page.getByTestId("library-screen")).toBeVisible();
  await expect(page.getByTestId("library-detail")).toContainText("anna neutral");
  expect(await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().requestedAsset)).toBeNull();
});

test("requested export target opens Export with that target selected", async ({ page }) => {
  await page.evaluate(() => {
    const store = (window as any).__VN_EDITOR_STORE__;
    const api = store.getState().api;
    store.setState({ api: {
      ...api,
      async exportTargets() {
        const list = await api.exportTargets();
        return list.map((item: any) => item.target === "windows" ? { ...item, available: true, problem: null, reason: null } : item);
      },
    } });
  });
  // Let the Export window load the target list from the API above.
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await expect(page.getByRole("radio", { name: /Windows/ })).toBeEnabled();
  await expect(page.getByRole("radio", { name: /Browser/ })).toBeChecked();
  await page.getByTestId("export-close").click();
  await page.evaluate(() => {
    const store = (window as any).__VN_EDITOR_STORE__;
    store.setState({ requestedExportTarget: "windows" });
    store.getState().setTab("export");
  });
  await expect(page.locator(".v2-export-window")).toBeVisible();
  await expect(page.getByRole("radio", { name: /Windows/ })).toBeChecked();
  await expect(page.getByRole("radio", { name: /Browser/ })).not.toBeChecked();
  expect(await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().requestedExportTarget)).toBeNull();
});
