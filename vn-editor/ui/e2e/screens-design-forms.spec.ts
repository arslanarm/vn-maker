import { expect, test } from "@playwright/test";
import { searchAllSettings, setInvalidBaseWidth } from "./design";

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
  await page.getByTestId("open-legacy-fields").click();
  await expect(page.getByRole("button", { name: "Design", exact: true })).toBeVisible();
  const frame = page.locator('iframe[title="player-preview"]');
  await expect(frame).toHaveAttribute("data-preview-ready", "1");

  // Options layout: add a group with one built-in setting; the validator warns
  // about all the omitted settings.
  const options = page.locator('[data-design-block="options"]');
  await expect(options).toBeVisible();
  const group = options.locator('[data-options-group="0"]');
  await expect(group.locator('[data-option-setting="skip.unread"]')).toBeVisible();
  await group.getByRole("button", { name: "Remove: skip.unread" }).click();
  await expect(
    options.locator(".theme-issue").filter({ hasText: /omits the built-in setting/ }).filter({ hasText: "skip.unread" }),
  ).toBeVisible();
  await expect(frame).toHaveAttribute("src", /screen=settings/);

  // Save/Load pages: 2 columns × 3 rows × 10 manual pages with small thumbnails.
  const save = page.locator('[data-design-block="save-slots"]');
  await expect(save).toBeVisible();
  await save.locator('[data-save-field="thumbnail"]').selectOption("small");
  await save.locator('[data-save-field="columns"]').fill("2");
  await save.locator('[data-save-field="rows"]').fill("3");
  await save.locator('[data-save-field="pages-enabled"]').check();
  await save.locator('[data-save-field="manual-pages"]').fill("10");
  const estimate = save.getByTestId("save-storage-estimate");
  await expect(estimate).toContainText("Manual slots: 60");
  await expect(estimate).toContainText("estimated web storage");
  await expect(estimate).toContainText("MB");
  await expect(frame).toHaveAttribute("src", /screen=load/);

  // Existing generic text-style fields stay editable in the saves section.
  const titleColor = page.locator(
    '[data-theme-path="save_slots.card.title_style.color"] input.hex',
  );
  await expect(titleColor).toBeVisible();
  await titleColor.fill("#ff0000");
  await expect(titleColor).toHaveValue("#ff0000");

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
  await page.getByTestId("open-legacy-fields").click();
  await expect(page.getByRole("button", { name: "Design", exact: true })).toBeVisible();
  await expect(
    page.locator('[data-design-block="options"] [data-options-group="0"] [data-option-setting="display.fullscreen"]'),
  ).toBeVisible();
  await expect(
    page.locator('[data-design-block="options"] [data-option-setting="skip.unread"]'),
  ).toHaveCount(0);
  await expect(
    page.locator('[data-design-block="save-slots"] [data-save-field="columns"]'),
  ).toHaveValue("2");
  await expect(
    page.locator('[data-design-block="save-slots"] [data-save-field="rows"]'),
  ).toHaveValue("3");
  await expect(
    page.locator('[data-design-block="save-slots"] [data-save-field="pages-enabled"]'),
  ).toBeChecked();
  await expect(
    page.locator('[data-design-block="save-slots"] [data-save-field="manual-pages"]'),
  ).toHaveValue("10");
  await expect(
    page.locator('[data-theme-path="save_slots.card.title_style.color"] input.hex'),
  ).toHaveValue("#ff0000");
});

test("Screens Design: player font choices show validation issues and cap at 3", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.getByTestId("open-legacy-fields").click();
  const choices = page.locator('[data-theme-path="fonts.player_choices"]');
  await expect(choices).toBeVisible();
  await expect(choices).toContainText("2 MB");
  for (let i = 0; i < 3; i++) {
    await choices.locator("button", { hasText: "Player choice" }).click();
  }
  const add = choices.locator("button", { hasText: "Player choice" });
  await expect(add).toBeDisabled();
  // A custom font file without a licence is reported inline by the validator.
  const first = choices.locator('[data-theme-path="fonts.player_choices.0"]');
  await first.locator("select").first().selectOption({ index: 1 });
  await expect(first.locator(".theme-issue", { hasText: "missing its licence file" })).toBeVisible();
  await choices.locator('[data-design-action="reset-player-choices"]').click();
  await expect(choices.locator('[data-theme-path="fonts.player_choices.0"]')).toHaveCount(0);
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
