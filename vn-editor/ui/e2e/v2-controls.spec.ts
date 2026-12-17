import { expect, test } from "@playwright/test";

test("v2 controls: font, keyboard, hints and layout", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/?v2-controls=1");
  const sheet = page.getByTestId("v2-controls-sheet");
  await expect(sheet).toBeVisible();
  expect(await page.evaluate(async () => { await document.fonts.load("12px Golos"); return document.fonts.check("12px Golos"); })).toBe(true);

  const size = page.getByLabel("Font size", { exact: true });
  await size.focus();
  await expect(page.locator(".v2-hint-line")).toContainText("Size of the dialogue text.");
  await page.getByLabel("Font size value").fill("44");
  await expect(page.getByLabel("Font size value")).toHaveValue("44");

  await page.getByRole("button", { name: "Anchor top-left" }).click();
  await expect(page.getByRole("button", { name: "Anchor top-left" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("radio", { name: "Right" }).click();
  await expect(page.getByRole("radio", { name: "Right" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("radio", { name: "Right" }).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("radio", { name: "Center" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("switch", { name: "Shadow" }).click();
  await expect(page.getByRole("switch", { name: "Shadow" })).toHaveAttribute("aria-checked", "false");
  await page.getByLabel("Position X").fill("25");
  await page.getByRole("radio", { name: "Motion Slow end" }).click();
  await expect(page.getByRole("radio", { name: "Motion Slow end" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("button", { name: "Reset" }).first()).toBeVisible();

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
});
