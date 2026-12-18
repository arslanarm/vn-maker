import { expect, type Page } from "@playwright/test";

/** Selects a stage element by owner id and opens its All settings panel. */
export async function openAllSettingsFor(page: Page, owner: string) {
  await page.evaluate((id) => {
    const store = (window as unknown as {
      __VN_EDITOR_STORE__: { getState(): { setVisualSelectedId(value: string | null): void } };
    }).__VN_EDITOR_STORE__;
    store.getState().setVisualSelectedId(id);
  }, owner);
  await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", owner);
  await page.getByTestId("open-all-settings").click();
  const all = page.getByTestId("v2-all-settings");
  await expect(all).toBeVisible();
  return all;
}

/** Reads a value from the open project's theme by a dotted path. */
export function themeAt(page: Page, path: string) {
  return page.evaluate((dotted) => {
    const store = (window as unknown as {
      __VN_EDITOR_STORE__: { getState(): { snapshot: { theme: unknown } | null } };
    }).__VN_EDITOR_STORE__;
    let value: unknown = store.getState().snapshot?.theme;
    for (const key of dotted.split(".")) {
      value = value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined;
    }
    return value ?? null;
  }, path);
}

/**
 * Opens All settings from the empty Design panel and searches it, which also
 * reaches settings without a stage owner (game size, window).
 */
export async function searchAllSettings(page: Page, query: string) {
  await page.evaluate(() => {
    const store = (window as unknown as {
      __VN_EDITOR_STORE__: { getState(): { setVisualSelectedId(value: string | null): void } };
    }).__VN_EDITOR_STORE__;
    store.getState().setVisualSelectedId(null);
  });
  const all = page.getByTestId("v2-all-settings");
  if (!(await all.isVisible())) {
    await page.getByTestId("open-all-settings").click();
    await expect(all).toBeVisible();
  }
  await all.getByTestId("all-settings-search").fill(query);
  return all;
}
