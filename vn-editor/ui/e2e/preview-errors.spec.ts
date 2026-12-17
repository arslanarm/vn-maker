import { expect, test } from "@playwright/test";

test("preview validation errors show a plain message and open Problems", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: /Rooftop/ }).click();
  await page.locator(".steps li button.step").filter({ hasText: "Nice" }).first().click();
  const player = page.frameLocator('iframe[data-testid="preview-frame"]');
  await expect(player.locator("#still-line")).toContainText("Nice");

  await page.evaluate(() => {
    const store = (
      window as unknown as {
        __VN_EDITOR_STORE__: {
          getState(): { snapshot: { theme: Record<string, unknown> } };
          setState(value: Record<string, unknown>): void;
        };
      }
    ).__VN_EDITOR_STORE__;
    const state = store.getState();
    const theme = state.snapshot.theme as {
      title: { button_position: { x: number; y: number } };
    };
    store.setState({
      snapshot: {
        ...state.snapshot,
        // A screens change reloads the step preview through previewStill, whose
        // mock now returns the structured validation error for the bad theme.
        screens: null,
        theme: {
          ...theme,
          title: {
            ...theme.title,
            button_position: { ...theme.title.button_position, y: -0.3 },
          },
        },
      },
    });
  });

  const stepError = page.getByTestId("preview-error");
  await expect(stepError.locator("span").first()).toContainText("The preview couldn’t start", { timeout: 5000 });
  await expect(stepError.locator("span").first()).not.toContainText("Theme has problems");
  await expect(stepError.getByTestId("details-fold")).toBeVisible();
  await expect(stepError).not.toContainText("[object Object]");

  await page.getByRole("button", { name: "Screens", exact: true }).click();
  const screenError = page.getByTestId("screen-preview-error");
  await expect(screenError).toContainText("Theme has problems", { timeout: 5000 });
  await expect(screenError).not.toContainText("[object Object]");
  await screenError.getByRole("link", { name: "Open Problems" }).click();
  await expect(page.getByRole("heading", { name: "Problems" })).toBeVisible();
});
