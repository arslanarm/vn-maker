import { expect, test, type Page } from "@playwright/test";

async function dragHandle(page: Page, fromName: string, toName: string) {
  // The list can be below the fold of the panel: both ends must be in view.
  const source = page.getByRole("button", { name: fromName });
  await source.evaluate((node) => node.scrollIntoView({ block: "center" }));
  const from = await source.boundingBox();
  const to = await page.getByRole("button", { name: toName }).boundingBox();
  if (!from || !to) throw new Error("drag handle not found");
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
  await expect(page.locator(".drop-target").filter({ has: page.getByRole("button", { name: toName }) })).toHaveCount(1);
  await page.mouse.up();
}

test("steps and choice options reorder by drag and keyboard", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("heading", { name: "Scenes" }).waitFor();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();

  const stepOrder = () =>
    page.evaluate(() => {
      const store = (
        window as unknown as {
          __VN_EDITOR_STORE__: {
            getState(): {
              snapshot: { project: { scenes: Record<string, { steps: { type: string }[] }> } };
            };
          };
        }
      ).__VN_EDITOR_STORE__.getState();
      return store.snapshot.project.scenes.rooftop.steps.map((step) => step.type);
    });

  expect(await stepOrder()).toEqual([
    "background",
    "music",
    "show",
    "line",
    "line",
    "sound",
  ]);

  const background = page.getByRole("button", { name: "Reorder background step" });
  await dragHandle(page, "Reorder show step", "Reorder background step");
  await expect.poll(stepOrder).toEqual([
    "show",
    "background",
    "music",
    "line",
    "line",
    "sound",
  ]);

  await background.focus();
  await page.keyboard.press("Alt+ArrowDown");
  await expect.poll(stepOrder).toEqual([
    "show",
    "music",
    "background",
    "line",
    "line",
    "sound",
  ]);
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeEnabled();

  const options = () =>
    page.evaluate(() => {
      const store = (
        window as unknown as {
          __VN_EDITOR_STORE__: {
            getState(): {
              snapshot: {
                project: {
                  scenes: Record<
                    string,
                    { exit: { type: string; options?: { text: string }[] } }
                  >;
                };
              };
            };
          };
        }
      ).__VN_EDITOR_STORE__.getState();
      return store.snapshot.project.scenes.rooftop.exit.options?.map((option) => option.text);
    });

  expect((await options())?.[0]).toBe("Say hello");
  await page.getByRole("button", { name: "Reorder option 2" }).scrollIntoViewIfNeeded();
  await dragHandle(page, "Reorder option 2", "Reorder option 1");
  await expect.poll(options).toEqual(["好的 — уйти", "Say hello"]);

  await page.getByRole("button", { name: "Reorder option 1" }).focus();
  await page.keyboard.press("Alt+ArrowDown");
  await expect(page.getByRole("button", { name: "Reorder option 2" })).toBeFocused();
  await expect.poll(options).toEqual(["Say hello", "好的 — уйти"]);

  // dnd-kit keeps a capture-phase click listener on `document` for 50 ms after a
  // drop (AbstractPointerSensor.detach) to swallow the click that ends a drag.
  // A click right after the keyboard reorder can land inside that window, so
  // retry until the app shows the saved state instead of assuming one click lands.
  const save = page.getByRole("button", { name: "Save", exact: true });
  const savedNotice = page.locator(".notice[role=\"status\"]");
  await expect(async () => {
    if (!(await savedNotice.isVisible())) {
      await save.click({ timeout: 2000 }).catch(() => {});
    }
    await expect(savedNotice).toContainText("Saved", { timeout: 1500 });
  }).toPass({ timeout: 10_000 });
  const savedOrder = await page.evaluate(() => {
    const saved = (
      window as unknown as {
        __VN_MOCK_SAVED_PROJECT__?: () => {
          scenes: Record<string, { steps: { type: string }[] }>;
        } | null;
      }
    ).__VN_MOCK_SAVED_PROJECT__?.();
    return saved?.scenes.rooftop.steps.map((step) => step.type);
  });
  expect(savedOrder).toEqual(["show", "music", "background", "line", "line", "sound"]);
});
