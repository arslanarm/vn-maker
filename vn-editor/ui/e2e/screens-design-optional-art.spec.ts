import { expect, test, type Page } from "@playwright/test";
import { SETTINGS } from "../src/theme/settingsCatalog";
import { searchAllSettings } from "./design";

type DesignState = {
  dirty: boolean;
  openPath: (path: string) => Promise<void>;
  snapshot: { theme: any };
};

async function pickInto(page: Page, path: string) {
  const all = await searchAllSettings(page, path);
  const row = all.getByTestId(`all-setting-${path}`);
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: /^Choose / }).first().click();
  await page.locator(".asset-picker-tile", { hasText: "theme_panel" }).first().click();
  await page.getByRole("button", { name: "Use selected" }).click();
}

const OPTIONAL_ART = [
  "hotspots.hint_button.image",
  "dialogue.adv.continue_indicator.image",
  "hotspots.visited.mark",
  "hotspots.visited.tint",
];

test("Screens Design optional hotspot and ADV art settings appear on a clean theme, save and reopen", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await expect(page.getByTestId("v2-empty-design")).toBeVisible();
  await page.getByTestId("open-all-settings").click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByTestId("reset-all-theme").click();

  // Every optional art setting is reachable on a clean theme (nothing set).
  for (const path of OPTIONAL_ART) {
    const all = await searchAllSettings(page, path);
    await expect(all.getByTestId(`all-setting-${path}`), path).toBeVisible();
  }

  // v2 has no "ADV mode" subtitle: every dialogue.adv.* setting belongs to a
  // full-width element of its own, and search results name that element.
  const adv = SETTINGS.filter((setting) => setting.file === "theme" && setting.path.startsWith("dialogue.adv."));
  expect(adv.length).toBeGreaterThan(5);
  for (const setting of adv) {
    expect(setting.owner ?? "", setting.path).toMatch(/^game\.dialogue\.adv\./);
  }
  // The search result names the same element as its inspector heading.
  const ownerName = async (owner: string) => {
    await page.evaluate((id) => {
      const store = (window as unknown as { __VN_EDITOR_STORE__: { getState(): { setVisualSelectedId(value: string): void } } }).__VN_EDITOR_STORE__;
      store.getState().setVisualSelectedId(id);
    }, owner);
    const inspector = page.getByTestId("v2-inspector");
    await expect(inspector).toHaveAttribute("data-owner", owner);
    return ((await inspector.locator("h3").first().textContent()) ?? "").trim();
  };
  const resultOwner = async (query: string, path: string) => {
    const all = await searchAllSettings(page, query);
    const text = all.getByTestId(`all-setting-${path}`).locator(".v2-all-owner");
    await expect(text).toBeVisible();
    return ((await text.textContent()) ?? "").split(" › ")[0].trim();
  };
  for (const locale of ["en", "ru"]) {
    await page.getByTestId("language-switch").selectOption(locale);
    await page.getByTestId("strip-card-game").click();
    const advName = await ownerName("game.dialogue.adv.continue");
    expect(await resultOwner("dialogue.adv.continue_indicator.image", "dialogue.adv.continue_indicator.image"), locale).toBe(advName);
    await page.getByTestId("strip-card-extras").click();
    const dividerName = await ownerName("extras.divider");
    expect(await resultOwner("extras.divider.image", "extras.divider.image"), locale).toBe(dividerName);
  }
  await page.getByTestId("language-switch").selectOption("en");
  await expect(page.getByTestId("language-switch")).toHaveValue("en");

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
  for (const path of ["hotspots.hint_button.image", "dialogue.adv.continue_indicator.image"]) {
    const all = await searchAllSettings(page, path);
    await expect(all.getByTestId(`all-setting-${path}`), path).toContainText("theme_panel.png");
  }
});
