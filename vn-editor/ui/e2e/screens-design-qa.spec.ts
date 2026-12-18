import { expect, test } from "@playwright/test";
import { openAllSettingsFor, searchAllSettings, setInvalidBaseWidth, themeAt } from "./design";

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
  const all = await searchAllSettings(page, "resolution");
  const width = all.getByTestId("all-setting-screen.base_width").locator('input[type="number"]').first();
  const height = all.getByTestId("all-setting-screen.base_height").locator('input[type="number"]').first();
  await width.fill("1200");
  await height.fill("800");
  await width.fill("1280");
  await width.press("Tab");
  const box = await openAllSettingsFor(page, "game.dialogue.box");
  const mode = box.getByTestId("all-setting-dialogue.mode");
  await mode.getByRole("radio", { name: "Full width" }).click();
  await expect.poll(() => themeAt(page, "dialogue.mode")).toBe("adv");
  // Reset the changed row (v2 resets per row).
  await mode.locator(".v2-reset").click();
  await expect.poll(() => themeAt(page, "dialogue.mode")).not.toBe("adv");
  await expect(mode.getByRole("radio", { name: "Box" })).toHaveAttribute("aria-checked", "true");
  expect(problems).toEqual([]);
});

test("generic theme field shows inline issue, focuses from Problems and clears when fixed", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  const all = await searchAllSettings(page, "Game width");
  const row = all.getByTestId("all-setting-screen.base_width");
  const input = row.locator('input[type="number"]').first();
  await expect(input).toHaveValue("1280");

  // v2 number fields clamp to 640…3840, so the bad value comes from the file.
  await setInvalidBaseWidth(page, 0);
  const inline = row.locator('.error-text[data-theme-issue-field="screen.base_width"]');
  await expect(inline).toBeVisible({ timeout: 5000 });
  await expect(inline).toContainText(/between 640 and 3840\s?px \(now 0\s?px\)/);
  await expect(inline).not.toContainText("[object Object]");
  await expect(row.locator(".v2-setting-row")).toHaveClass(/has-issue/);

  await page.locator(".rail").getByRole("button", { name: /Problems/ }).click();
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

// v2 has no "link sides" toggle: the dialogue box padding is one joined row
// with four side fields. One side edit writes the whole padding object in
// one tick and is one undo step.
test("joined padding row writes a side in one tick and undoes as one step", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.getByTestId("strip-card-game").click();
  const all = await openAllSettingsFor(page, "game.dialogue.box");
  const group = all.locator('.v2-setting-row[data-setting-path="dialogue.box.padding"]');
  await expect(group).toBeVisible();
  const readPadding = () =>
    page.evaluate(() => {
      const store = (
        window as unknown as {
          __VN_EDITOR_STORE__: { getState(): { snapshot: { theme: { dialogue: { box: { padding: Record<string, number> } } } } } };
        }
      ).__VN_EDITOR_STORE__;
      return store.getState().snapshot.theme.dialogue.box.padding;
    });
  const sideField = (cls: string) => group.locator(`input.v2-inset-${cls}`);
  const original = await readPadding();
  await sideField("l").fill("37");
  await sideField("l").press("Enter");
  await expect.poll(readPadding).toEqual({ ...original, left: 37 });
  await expect(sideField("l")).toHaveValue("37");
  await expect(sideField("t")).toHaveValue(String(original.top));
  await page.getByTestId("history-undo").click();
  await expect.poll(readPadding).toEqual(original);
  await expect(sideField("l")).toHaveValue(String(original.left));
  await page.getByTestId("history-redo").click();
  await expect.poll(readPadding).toEqual({ ...original, left: 37 });
});
