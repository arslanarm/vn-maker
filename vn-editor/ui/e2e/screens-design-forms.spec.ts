import { expect, test } from "@playwright/test";
import { openAllSettingsFor, searchAllSettings, setInvalidBaseWidth, themeAt } from "./design";

type DesignState = {
  dirty: boolean;
  openPath: (path: string) => Promise<void>;
  snapshot: { theme: { options?: any; save_slots?: any } | null };
};

test("Screens Design: options groups warning, save pages estimate, preview updates, save and reopen", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  const frame = page.locator('iframe[title="player-preview"]');
  await expect(frame).toHaveAttribute("data-preview-ready", "1");

  // Options layout: remove a built-in setting from a group; the validator
  // warns that the settings screen omits it.
  let all = await openAllSettingsFor(page, "options.group.display");
  const items = all.getByTestId("list-options-items");
  await expect(items.locator('[data-list-row="skip.unread"]')).toBeVisible();
  await items.getByRole("button", { name: "Remove: Skip unread lines" }).click();
  await expect(
    items.locator(".theme-issue").filter({ hasText: /omits the built-in setting/ }).filter({ hasText: "skip.unread" }),
  ).toBeVisible();

  // Save/Load pages: the demo has 2 columns × 3 rows × 10 manual pages with
  // small thumbnails; the estimate follows each change.
  all = await openAllSettingsFor(page, "save.slots");
  const estimate = all.getByTestId("save-storage-estimate");
  await expect(estimate).toContainText("Manual slots: 60 (limit 60)");
  await all.getByTestId("all-setting-save_slots.columns").getByRole("button", { name: /decrease$/ }).click();
  await expect(estimate).toContainText("Manual slots: 30 (limit 60)");
  await all.getByTestId("all-setting-save_slots.columns").getByRole("button", { name: /increase$/ }).click();
  await expect(estimate).toContainText("Manual slots: 60 (limit 60)");
  await expect(estimate).toContainText(/about \d\.\d MB in the browser/);

  // Generic text-style fields stay editable for the saves.
  const titleColor = all.getByTestId("all-setting-save_slots.card.title_style.color").locator('input[type="color"]');
  await titleColor.fill("#ff0000");
  await expect.poll(() => themeAt(page, "save_slots.card.title_style.color")).toBe("#ff0000");

  // The preview reloads through the existing debounced preview path.
  await expect(frame).toHaveAttribute("src", /still=1/);
  await expect(frame).toHaveAttribute("data-preview-ready", "1");

  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => DesignState } })
          .__VN_EDITOR_STORE__;
        return store.getState().dirty;
      }),
    )
    .toBe(false);

  const savedTheme = await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => DesignState } })
      .__VN_EDITOR_STORE__;
    return store.getState().snapshot.theme;
  });
  expect(savedTheme?.options?.groups?.[0]?.items).not.toContain("skip.unread");
  expect(savedTheme?.save_slots?.pages?.enabled).toBe(true);
  expect(savedTheme?.save_slots?.pages?.manual_pages).toBe(10);
  expect(savedTheme?.save_slots?.columns).toBe(2);
  expect(savedTheme?.save_slots?.rows).toBe(3);
  expect(savedTheme?.save_slots?.card?.title_style?.color).toBe("#ff0000");

  // Reopen the project and check the edited fields survive.
  await page.evaluate(async () => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => DesignState } })
      .__VN_EDITOR_STORE__;
    await store.getState().openPath("demo");
  });
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  all = await openAllSettingsFor(page, "options.group.display");
  await expect(all.getByTestId("list-options-items").locator('[data-list-row="display.fullscreen"]')).toBeVisible();
  await expect(all.getByTestId("list-options-items").locator('[data-list-row="skip.unread"]')).toHaveCount(0);
  all = await openAllSettingsFor(page, "save.slots");
  await expect(all.getByTestId("save-storage-estimate")).toContainText("Manual slots: 60 (limit 60)");
  await expect(all.getByTestId("all-setting-save_slots.card.title_style.color").locator('input[type="color"]')).toHaveValue("#ff0000");
});

test("Screens Design: player font choices show validation issues and cap at 3", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  const all = await openAllSettingsFor(page, "game.dialogue.box");
  const choices = all.getByTestId("list-font-choices");
  await expect(choices).toBeVisible();
  for (let i = 0; i < 3; i++) {
    await all.getByTestId("list-font-choices-add").click();
  }
  await expect(all.getByTestId("list-font-choices-add")).toBeDisabled();
  await expect(all.getByTestId("list-font-choices-add-reason")).toHaveText("No more than 3 choices");
  // A custom font file without a licence is reported by the validator.
  await all.getByTestId("list-font-choices").getByRole("button", { name: "Choice 1", exact: true }).click();
  await all.getByTestId("all-setting-fonts.player_choices[].path").locator("select").selectOption({ index: 1 });
  await expect(all.getByTestId("list-font-choices").locator(".theme-issue", { hasText: "missing its licence file" })).toBeVisible();
  await all.getByTestId("list-font-choices-reset").click();
  await expect(all.getByTestId("list-font-choices").locator("[data-list-row]")).toHaveCount(0);
});

test("Screens Design: theme_value range and aspect text is meaningful in en and ru", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  // v2 number fields clamp to their range, so the bad value comes from the file.
  await setInvalidBaseWidth(page, 100);
  const all = await searchAllSettings(page, "Game width");
  const inline = all.getByTestId("all-setting-screen.base_width").getByTestId("setting-issues");
  // The row shows the range in the field's own unit.
  await expect(inline).toContainText(/between 640 and 3840\s?px/);
  await expect(inline.locator('[data-testid="details-fold"]').first()).toBeVisible();
  await expect(inline.locator('[data-testid="details-fold"]').first()).not.toHaveAttribute("open", "");
  await expect(inline).toContainText(/now 100\s?px/);
  await expect(inline).toContainText("isn’t 16:9 or 4:3");
  await expect(inline).not.toContainText("«»");

  await page.locator(".rail").getByRole("button", { name: /Problems/ }).click();
  const problems = page.locator(".problems");
  await expect(problems).toContainText("between 640 and 3840");
  await expect(problems).toContainText("now 100");
  await expect(problems).toContainText("isn’t 16:9 or 4:3");
  await expect(problems).not.toContainText("«»");

  await page.locator('[data-testid="language-switch"]').selectOption("ru");
  await expect(problems).toContainText("от 640 до 3840");
  await expect(problems).toContainText("сейчас 100");
  await expect(problems).toContainText("не 16:9 и не 4:3");
  await expect(problems).not.toContainText("«»");

  await page.getByRole("button", { name: "Экраны", exact: true }).click();
  const ruAll = await searchAllSettings(page, "Ширина игры");
  const ruInline = ruAll.getByTestId("all-setting-screen.base_width").getByTestId("setting-issues");
  await expect(ruInline).toContainText(/от 640 до 3840\s?px/);
  await expect(ruInline).toContainText(/сейчас 100\s?px/);
  await expect(ruInline).toContainText("не 16:9 и не 4:3");
  await expect(ruInline).not.toContainText("«»");
});
