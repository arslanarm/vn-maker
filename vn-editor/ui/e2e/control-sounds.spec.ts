import { expect, test, type Page } from "@playwright/test";

const controlSounds = (page: Page) =>
  page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    const theme = store.getState().snapshot.theme ?? {};
    return { on: theme.menus?.control_sounds === true, click: theme.options?.tabs?.style?.sounds?.click ?? null };
  });

for (const locale of ["en", "ru"] as const) {
  test(`Choosing a tab click sound turns control sounds on, undo turns them off (${locale})`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem("vn-editor-locale", value), locale);
    await page.goto("/");
    await page.getByRole("button", { name: locale === "ru" ? "Открыть демо-проект" : "Open demo project" }).click();
    await page.getByRole("button", { name: locale === "ru" ? "Экраны" : "Screens", exact: true }).click();
    expect(await controlSounds(page)).toEqual({ on: false, click: null });

    await page.getByTestId("open-all-settings").click();
    await page.getByTestId("all-settings-search").fill(locale === "ru" ? "звук" : "sound");
    const all = page.getByTestId("v2-all-settings");
    const toggle = all.getByTestId("all-setting-menus.control_sounds");
    const click = all.getByTestId("all-setting-options.tabs.style.sounds.click");
    await expect(toggle).toContainText(locale === "ru" ? "Звуки на вкладках и малых кнопках" : "Sounds on tabs and small buttons");
    await expect(toggle.getByRole("switch")).toHaveAttribute("aria-checked", "false");
    await expect(click).toBeVisible();
    await expect(click).not.toHaveClass(/v2-inactive/);

    await click.locator(".asset-picker-value .small").first().click();
    await page.locator(".asset-audio-list button.small", { hasText: "ui_click.ogg" }).first().click();
    await page.getByRole("button", { name: locale === "ru" ? "Выбрать" : "Use selected", exact: true }).click();
    await expect.poll(() => controlSounds(page)).toEqual({ on: true, click: "assets/audio/ui_click.ogg" });
    await expect(toggle.getByRole("switch")).toHaveAttribute("aria-checked", "true");

    // One undo takes back both the sound and the switch it turned on.
    await page.getByTestId("history-undo").click();
    await expect.poll(() => controlSounds(page)).toEqual({ on: false, click: null });
    await expect(toggle.getByRole("switch")).toHaveAttribute("aria-checked", "false");
  });
}
