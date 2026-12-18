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

test("Export failure renders plain message with a closed Details fold", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: any }).__VN_EDITOR_STORE__;
    const api = store.getState().api;
    store.setState({ api: { ...api, async exportProject() { throw { code: "export.validation", params: { count: 2 }, message: "raw export stack" }; } } });
  });
  await page.locator("header").getByRole("button", { name: "Export", exact: true }).click();
  await page.getByLabel("Output folder").fill("/mock/exports");
  const primary = page.locator(".v2-export-foot .primary");
  await primary.click();
  const error = page.getByTestId("export-error");
  await expect(error).toBeVisible();
  await expect(error.getByTestId("details-fold")).toBeVisible();
  await expect(error.getByTestId("details-fold")).not.toHaveAttribute("open", "");
  await expect(error.locator("span").first()).not.toContainText("raw export stack");
});
