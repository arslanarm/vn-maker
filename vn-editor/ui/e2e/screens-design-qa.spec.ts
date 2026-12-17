import { expect, test } from "@playwright/test";

test("Design edits do not log React update-while-rendering errors", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (message) => {
    const text = message.text();
    if (message.type() === "error" || text.includes("Cannot update a component")) {
      problems.push(`${message.type()}: ${text}`);
    }
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.getByTestId("open-legacy-fields").click();
  await expect(page.locator('[data-theme-path="screen.base_width"]')).toBeVisible();

  await page.locator('[data-theme-path="screen.base_width"] input[type="number"]').fill("1200");
  await page.locator('[data-theme-path="screen.base_height"] input[type="number"]').fill("800");
  await page.locator('[data-theme-path="dialogue.mode"] select').selectOption("adv");
  await page.locator('[data-theme-path="screen.base_width"] input[type="number"]').fill("1280");
  await page.locator(".theme-reset-section").first().click();
  await page.waitForTimeout(400);
  expect(problems).toEqual([]);
});

test("generic theme field shows inline issue, focuses from Problems and clears when fixed", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.getByTestId("open-legacy-fields").click();
  const input = page.locator('[data-theme-path="screen.base_width"] input[type="number"]');
  await expect(input).toHaveValue("1280");

  await input.fill("0");
  const inline = page.locator('[data-theme-issues="screen.base_width"]');
  await expect(inline).toBeVisible({ timeout: 5000 });
  await expect(inline).toContainText(/between 640 and 3840/);
  await expect(inline).not.toContainText("[object Object]");

  await page.locator("header").getByRole("button", { name: /^Problems/ }).click();
  await page.locator(".v2-problem-card", { hasText: "between 640 and 3840" }).locator(".v2-repair").first().click();
  await expect(page.getByTestId("v2-all-settings")).toBeVisible();
  const allInput = page.locator('.v2-all-settings [data-setting-path="screen.base_width"] input[type="number"]');
  await expect(allInput).toBeVisible();
  await expect(page.locator('.v2-all-settings [data-setting-path="screen.base_width"]')).toHaveClass(/issue-focus/);
  await expect(page.locator('.v2-all-settings [data-setting-path="screen.base_width"] input:focus')).toHaveCount(1);
  await expect(allInput).toHaveValue("0");

  await allInput.fill("1280");
  await allInput.press("Enter");
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { snapshot: { issues: Array<{ field?: string }> } } } })
          .__VN_EDITOR_STORE__.getState().snapshot.issues.some((issue) => issue.field === "screen.base_width"),
      ),
    )
    .toBe(false);
});

test("linked padding writes all four sides in one tick", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.getByTestId("open-legacy-fields").click();
  const group = page.locator('[data-theme-path="dialogue.box.padding"]');
  await expect(group).toBeVisible();
  const link = group.locator("label.checkbox input");
  if (!(await link.isChecked())) await link.check();
  const left = group.locator('[data-theme-subfield="dialogue.box.padding.left"]');
  const readPadding = () =>
    page.evaluate(() => {
      const store = (
        window as unknown as {
          __VN_EDITOR_STORE__: { getState(): { snapshot: { theme: { dialogue: { box: { padding: Record<string, number> } } } } } };
        }
      ).__VN_EDITOR_STORE__;
      return store.getState().snapshot.theme.dialogue.box.padding;
    });
  const original = await readPadding();
  await left.fill("37");
  for (const side of ["left", "top", "right", "bottom"]) {
    await expect(group.locator(`[data-theme-subfield="dialogue.box.padding.${side}"]`)).toHaveValue("37");
  }
  expect(await readPadding()).toEqual({ left: 37, top: 37, right: 37, bottom: 37 });
  // One linked change is one undo step for all four sides.
  await page.getByTestId("history-undo").click();
  for (const side of ["left", "top", "right", "bottom"]) {
    await expect(group.locator(`[data-theme-subfield="dialogue.box.padding.${side}"]`)).toHaveValue(String(original[side]));
  }
  expect(await readPadding()).toEqual(original);
  await page.getByTestId("history-redo").click();
  expect(await readPadding()).toEqual({ left: 37, top: 37, right: 37, bottom: 37 });
});
