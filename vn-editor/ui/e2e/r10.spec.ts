import { expect, test } from "@playwright/test";

test("Welcome rows are wide and Help does not overlap the title at 1440 and 1280", async ({ page }) => {
  for (const [w, h] of [[1440, 900], [1280, 720]] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.goto("/");
    for (const id of ["welcome-start-tutorial", "welcome-open-example", "welcome-new-empty"]) {
      const box = await page.getByTestId(id).boundingBox();
      if (!box) throw new Error(`no ${id}`);
      expect(box.width).toBeGreaterThanOrEqual(300);
    }
    const title = await page.locator(".v2-welcome h1").boundingBox();
    const help = await page.getByTestId("help-button").boundingBox();
    expect(title && help).toBeTruthy();
    const overlap = !(help!.x >= title!.x + title!.width || help!.x + help!.width <= title!.x || help!.y >= title!.y + title!.height || help!.y + help!.height <= title!.y);
    expect(overlap).toBe(false);
  }
});


