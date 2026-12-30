import { expect, type Page } from "@playwright/test";

/** Leave the demo and open it again from the "disk", without its unsaved edits:
 * the project that is open already would not be opened once more. */
export async function reopenDemo(page: Page) {
  await page.evaluate(() => { void (window as any).__VN_EDITOR_STORE__.getState().leaveToStart(); });
  const welcome = page.getByTestId("welcome-recents");
  const discard = page.getByTestId("confirm-other");
  await expect(welcome.or(discard)).toBeVisible();
  if (await discard.isVisible()) await discard.click();
  await expect(welcome).toBeVisible();
  await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().openPath("demo"));
  await expect(page.locator(".v2-shell")).toBeVisible();
}
