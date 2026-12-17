import { expect, test } from "@playwright/test";

type DesignState = {
  dirty: boolean;
  openPath: (path: string) => Promise<void>;
  snapshot: { theme: any };
};

async function pickInto(page: import("@playwright/test").Page, path: string) {
  const field = page.locator(`[data-theme-path="${path}"]`).first();
  await expect(field).toBeVisible();
  await field.locator("button.small").first().click();
  await page.locator(".asset-picker-tile", { hasText: "theme_panel" }).first().click();
  await page.getByRole("button", { name: "Use selected" }).click();
}

test("Screens Design optional hotspot and ADV art fields appear on a clean theme, save and reopen", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.getByTestId("open-legacy-fields").click();
  await page.getByRole("button", { name: "Reset all", exact: true }).click();

  await expect(page.locator('[data-theme-path="hotspots.hint_button.image"]')).toBeVisible();
  await expect(page.locator('[data-theme-path="dialogue.adv.continue_indicator.image"]')).toBeVisible();
  await expect(page.locator('[data-theme-path="hotspots.visited.mark"]')).toBeVisible();
  await expect(page.locator('[data-theme-path="hotspots.visited.tint"]')).toBeVisible();

  // ADV image and every dialogue.adv.* field sit under the "ADV mode" subtitle.
  const dialogue = page.locator("details.theme-section").filter({
    has: page.locator("summary", { hasText: /^Dialogue window$/ }),
  });
  await expect(dialogue.locator('[data-section-title="ADV mode"]')).toBeVisible();
  const advPlacement = await dialogue.evaluate((section) => {
    const out: Record<string, string> = {};
    let title = "";
    for (const node of Array.from(section.querySelectorAll<HTMLElement>("[data-section-title], [data-theme-path]"))) {
      const heading = node.dataset.sectionTitle;
      if (heading !== undefined) {
        title = heading;
        continue;
      }
      const path = node.dataset.themePath ?? "";
      if (path.startsWith("dialogue.adv.") && !(path in out)) out[path] = title;
    }
    return out;
  });
  expect(advPlacement["dialogue.adv.continue_indicator.image"]).toBe("ADV mode");
  expect(Object.keys(advPlacement).length).toBeGreaterThan(5);
  for (const [path, title] of Object.entries(advPlacement)) expect(title, path).toBe("ADV mode");

  // Search results for the ADV image keep the same subtitle context.
  const search = page.locator("input.theme-search");
  await search.fill("adv.continue_indicator.image");
  await expect(page.locator('[data-section-title="ADV mode"]')).toBeVisible();
  await expect(page.locator('[data-theme-path="dialogue.adv.continue_indicator.image"]')).toBeVisible();
  await page.getByTestId("language-switch").selectOption("ru");
  await expect(page.locator('[data-section-title="Режим ADV"]')).toBeVisible();
  await page.getByTestId("language-switch").selectOption("en");
  await search.fill("");

  // Divider search results keep their section subtitle.
  await search.fill("divider");
  await expect(page.locator('[data-section-title="Divider"]')).toBeVisible();
  await page.getByTestId("language-switch").selectOption("ru");
  await expect(page.locator('[data-section-title="Разделитель"]')).toBeVisible();
  await page.getByTestId("language-switch").selectOption("en");
  await search.fill("");

  await pickInto(page, "hotspots.hint_button.image");
  await pickInto(page, "dialogue.adv.continue_indicator.image");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => DesignState } }).__VN_EDITOR_STORE__;
        return store.getState().dirty;
      }),
    )
    .toBe(false);

  const saved = await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => DesignState } }).__VN_EDITOR_STORE__;
    return store.getState().snapshot.theme;
  });
  expect(saved.hotspots.hint_button.image).toBe("assets/images/theme_panel.png");
  expect(saved.dialogue.adv.continue_indicator.image).toBe("assets/images/theme_panel.png");

  await page.evaluate(async () => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => DesignState } }).__VN_EDITOR_STORE__;
    await store.getState().openPath("demo");
  });
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.getByTestId("open-legacy-fields").click();
  await expect(page.locator('[data-theme-path="hotspots.hint_button.image"] .asset-name')).toHaveText("theme_panel.png");
  await expect(page.locator('[data-theme-path="dialogue.adv.continue_indicator.image"] .asset-name')).toHaveText("theme_panel.png");
});
