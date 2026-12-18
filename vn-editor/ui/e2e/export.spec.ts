import { expect, test } from "@playwright/test";

test("export dialog lists targets, streams progress and reports success", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Export", exact: true }).click();

  await expect(page.getByRole("heading", { name: "Export" })).toBeVisible();
  await expect(page.getByRole("radio", { name: /Browser/ })).toBeChecked();
  await expect(page.getByRole("radio", { name: /Linux/ })).toBeDisabled();

  await page.getByRole("button", { name: "Choose folder…" }).click();
  await page.getByRole("button", { name: "Export for browser" }).click();

  await expect(page.getByLabel("Export progress")).toContainText("Validating the story");
  await expect(page.locator(".export-result[role=\"status\"]")).toContainText("Export finished");
  await expect(page.locator(".export-result[role=\"status\"]")).toContainText("web");
  await expect(page.getByRole("button", { name: "Open folder" })).toBeVisible();
});

test("Export window is centred at 1440 and 1280 and Export again allows another target", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: any }).__VN_EDITOR_STORE__;
    const api = store.getState().api;
    store.setState({ api: {
      ...api,
      async exportTargets() {
        const list = await api.exportTargets();
        return list.map((item: any) => item.target === "windows" ? { ...item, available: true, problem: null, reason: null } : item);
      },
      async exportProject(req: any, onProgress?: (m: string) => void) {
        onProgress?.("Validating the story");
        return { target: req.target, output: `/mock/exports/${req.target}`, game_name: "QA", bundle_size: 1000, warnings: [] };
      },
    } });
  });
  for (const [w, h] of [[1440, 900], [1280, 720]] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.getByRole("button", { name: "Export", exact: true }).click();
    const box = await page.locator(".v2-export-window").boundingBox();
    if (!box) throw new Error("no export window");
    expect(Math.abs(box.x + box.width / 2 - w / 2)).toBeLessThan(2);
    expect(Math.abs(box.y + box.height / 2 - h / 2)).toBeLessThan(2);
    expect(box.width).toBeLessThanOrEqual(762);
    await page.getByTestId("export-close").click();
  }
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("radio", { name: /Browser/ }).check();
  await page.getByRole("button", { name: "Choose folder…" }).click();
  await page.getByRole("button", { name: "Export for browser" }).click();
  await expect(page.locator('.export-result[role="status"]')).toContainText("Export finished");
  await page.getByTestId("export-again").click();
  await expect(page.getByRole("radio", { name: /Browser/ })).toBeChecked();
  await expect(page.getByLabel("Output folder")).toHaveValue("/mock/exports");
  await page.getByRole("radio", { name: /Windows/ }).check();
  await page.getByRole("button", { name: "Export for Windows" }).click();
  await expect(page.locator('.export-result[role="status"]')).toContainText("Export finished");
});

test("A-32: folder, progress and result survive Export → Scenes → Export", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("button", { name: "Choose folder…" }).click();
  await page.getByRole("button", { name: "Export for browser" }).click();
  const result = page.locator('.export-result[role="status"]');
  await expect(result).toContainText("Export finished");
  const progress = await page.getByLabel("Export progress").innerText();
  expect(progress).toContain("Validating the story");

  await page.getByTestId("export-close").click();
  await page.locator(".rail").getByRole("button", { name: /^Scenes/ }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  await expect(page.locator(".v2-export-window")).toBeHidden();

  await page.getByRole("button", { name: "Export", exact: true }).click();
  await expect(page.getByLabel("Export progress")).toBeVisible();
  expect(await page.getByLabel("Export progress").innerText()).toBe(progress);
  await expect(result).toContainText("Export finished");
  // The chosen folder and target are still there behind the result.
  await page.getByTestId("export-again").click();
  await expect(page.getByLabel("Output folder")).toHaveValue("/mock/exports");
  await expect(page.getByRole("radio", { name: /Browser/ })).toBeChecked();
});

test("Output folder is read-only and opens the folder picker on click and Enter", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: any }).__VN_EDITOR_STORE__;
    const api = store.getState().api;
    (window as any).__picks = 0;
    store.setState({ api: { ...api, async pickSaveFolder() { (window as any).__picks += 1; return `/mock/picked-${(window as any).__picks}`; } } });
  });
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const field = page.getByLabel("Output folder");
  await expect(field).toHaveAttribute("readonly", "");
  await expect(field).toHaveAttribute("placeholder", "Choose a folder…");
  await field.click();
  await expect(field).toHaveValue("/mock/picked-1");
  await field.press("Enter");
  await expect(field).toHaveValue("/mock/picked-2");
  await field.press("x");
  await expect(field).toHaveValue("/mock/picked-2");
});
