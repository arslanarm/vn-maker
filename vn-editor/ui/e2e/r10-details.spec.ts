import { expect, test } from "@playwright/test";

test("Shell error banner has a closed Details fold with code/raw", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  await page.evaluate(() => {
    const s = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    s.api = s.api;
    (window as unknown as { __VN_EDITOR_STORE__: { setState: (p: any) => void } }).__VN_EDITOR_STORE__.setState({ error: "raw backend failure", errorProblems: false, errorPreviewSource: null, errorAction: null, errorDetails: { code: "io.open", path: "project.json", raw: "raw backend failure" } });
  });
  const banner = page.locator(".v2-banners .error");
  await expect(banner).toContainText("raw backend failure");
  const fold = banner.getByTestId("details-fold");
  await expect(fold).toBeVisible();
  await expect(fold).not.toHaveAttribute("open", "");
  await fold.locator("summary").click();
  await expect(fold.getByTestId("details-text")).toContainText("code: io.open");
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
