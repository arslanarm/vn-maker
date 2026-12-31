import { expect, type Page } from "@playwright/test";

/** The player on the stage is the last one: no other page is on its way to
 * take its place (and what was clicked in it), and it has been sent the state
 * of now. Edits made while the first page loads bring a second one, which can
 * come much later on a busy computer (#2fyyf28c). */
export async function lastPlayerShown(page: Page) {
  const coming = page.locator('[data-testid="preview-frame-a"], [data-testid="preview-frame-b"]');
  const settled = () => expect(page.getByTestId("preview-frame")).toHaveAttribute("data-still-settled", "1", { timeout: 30_000 });
  await settled();
  await expect(coming).toHaveCount(0, { timeout: 30_000 });
  await settled();
}
