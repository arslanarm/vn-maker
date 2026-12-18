import { expect, test, type Frame } from "@playwright/test";
import { selectStepByText, typeLineOnStage } from "./v2";

function previewFrame(page: import("@playwright/test").Page): Frame {
  const frame = page.frames().find((item) => item.url().includes("mock-player"));
  if (!frame) throw new Error("preview frame not found");
  return frame;
}

test("hot-swaps project/theme in the loaded preview without reloading the iframe", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await selectStepByText(page, "Nice");
  const player = page.frameLocator('iframe[data-testid="preview-frame"]');
  await expect(player.locator("#still-line")).toContainText("Nice");
  // Mark the loaded iframe element; a reload/replacement would lose this marker.
  await page.locator('iframe[data-testid="preview-frame"]').evaluate((el) => {
    (el as HTMLElement).dataset.swapMarker = "same";
  });
  const frame = previewFrame(page);
  await expect.poll(async () => {
    return await frame.evaluate(() => ({
      // capability handshake reached the parent (iframe stays loaded).
      ready: true,
    }));
  }).toBeTruthy();
  const field = await typeLineOnStage(page, "Swapped line without reload");
  await expect(player.locator("#still-line")).toContainText("Swapped line without reload", { timeout: 5000 });
  await expect(page.locator('iframe[data-testid="preview-frame"]')).toHaveAttribute("data-swap-marker", "same");
  await expect(page.locator("iframe")).toHaveCount(1);
});

test("invalid swap keeps the last good frame and reports an error", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await selectStepByText(page, "Nice");
  const player = page.frameLocator('iframe[data-testid="preview-frame"]');
  await expect(player.locator("#still-line")).toContainText("Nice");
  const frame = previewFrame(page);
  const slot = await page.locator('iframe[data-testid="preview-frame"]').getAttribute("data-slot");
  await frame.evaluate(() => {
    window.postMessage({ type: "swap_project", project_json: '{"meta":', theme_json: "null" }, "*");
  });
  await expect(page.getByTestId("preview-error")).toContainText(/Preview swap failed/i, { timeout: 5000 });
  // The previous good line is still rendered (no blank frame).
  await expect(player.locator("#still-line")).toContainText("Nice");
  // The failed swap reloads the preview once, into the other slot. Typing
  // waits for it: the reload reopens the stage's text field.
  await expect(page.locator('iframe[data-testid="preview-frame"]')).not.toHaveAttribute("data-slot", slot!);
  await expect(page.getByTestId("story-stage")).toHaveAttribute("data-stage-mode", "live");
  // A following edit updates the frame, with no error left.
  const field = await typeLineOnStage(page, "Initial edit");
  await field.fill("Recovered after error");
  await expect(page.getByTestId("preview-error")).toHaveCount(0, { timeout: 5000 });
  await expect(player.locator("#still-line")).toContainText("Recovered after error");
});

test("screens edits fall back to reloading the step preview with the new screens.json", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await selectStepByText(page, "Nice");
  const player = page.frameLocator('iframe[data-testid="preview-frame"]');
  await expect(player.locator("#still-line")).toContainText("Nice");
  const frameEl = page.locator('iframe[data-testid="preview-frame"]');
  await frameEl.evaluate((el) => {
    (el as HTMLElement).dataset.swapMarker = "old-screens";
  });
  await page.evaluate(() => {
    const store = (window as unknown as {
      __VN_EDITOR_STORE__: {
        getState: () => {
          patchScreens: (patch: (screens: {
            help?: Array<{ id: string; title: string; rows: Array<{ keys: string; action: string }> }>;
          }) => unknown) => void;
        };
      };
    }).__VN_EDITOR_STORE__;
    store.getState().patchScreens((screens) => ({
      ...screens,
      help: [
        {
          id: "keys",
          title: "Keys",
          rows: [{ keys: "H", action: "Unsaved live help edit" }],
        },
      ],
    }));
  });
  await expect
    .poll(async () =>
      page.locator('iframe[data-testid="preview-frame"]').evaluate((el) =>
        (el as HTMLElement).dataset.swapMarker ?? null,
      ),
    )
    .toBeNull();
  await expect(player.locator("#still-line")).toContainText("Nice");
  await expect(page.locator("iframe")).toHaveCount(1);
});
