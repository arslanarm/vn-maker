import { expect, test, type Page } from "@playwright/test";

// #ywu3cd6a: a setting field or "Reset" used right after Undo, before the
// panel draws the undone theme, changes the theme as it is now. Before, it was
// built on the theme drawn before the Undo and silently undid the Undo.

const TOGGLE = "inspector-setting-extras.credits.auto_scroll";
const SPEED = "inspector-setting-extras.credits.scroll_speed";

const creditsTheme = (page: Page) =>
  page.evaluate(() => {
    const credits = (window as any).__VN_EDITOR_STORE__.getState().snapshot.theme?.extras?.credits ?? {};
    return { on: credits.auto_scroll === true, speed: credits.scroll_speed ?? null };
  });

/** Opens the credits settings, turns auto scroll on and sets the speed to 90.
 * Returns the speed the project had. */
async function creditsWithSpeed(page: Page, locale: "en" | "ru"): Promise<number | null> {
  await page.addInitScript((value) => localStorage.setItem("vn-editor-locale", value), locale);
  await page.goto("/");
  await page.getByRole("button", { name: locale === "ru" ? "Открыть демо-проект" : "Open demo project" }).click();
  await page.getByRole("button", { name: locale === "ru" ? "Экраны" : "Screens", exact: true }).click();
  await page.getByTestId("strip-card-extras").click();
  await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().setVisualSelectedId("extras.credits.main"));
  const inspector = page.getByTestId("v2-inspector");
  await expect(inspector).toHaveAttribute("data-owner", "extras.credits.main");
  await expect(inspector).toContainText(locale === "ru" ? "Прокручивать автоматически" : "Scroll automatically");

  const { speed: before } = await creditsTheme(page);
  expect(before).not.toBe(90);
  await inspector.getByTestId(TOGGLE).getByRole("switch").click();
  await expect.poll(() => creditsTheme(page)).toEqual({ on: true, speed: before });
  const value = inspector.getByTestId(SPEED).locator('input[type="number"]');
  await expect(value).toBeEnabled();
  await value.fill("90");
  await value.press("Enter");
  await expect.poll(() => creditsTheme(page)).toEqual({ on: true, speed: 90 });
  // The panel draws the speed and the switch's Reset before the Undo comes.
  await expect(inspector.getByTestId(TOGGLE).locator(".v2-reset")).toHaveJSProperty("hidden", false);
  await expect(value).toHaveValue("90");
  return before;
}

/** Undo and a click on the drawn row in one task, before the panel draws the undone theme. */
function undoThenClick(page: Page, row: string, selector: string) {
  return page.evaluate(
    ([rowId, inner]) => {
      (window as any).__VN_EDITOR_STORE__.getState().undo();
      document.querySelector<HTMLElement>(`[data-testid="${rowId}"] ${inner}`)!.click();
    },
    [row, selector],
  );
}

const undo = (page: Page) => page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().undo());

for (const locale of ["en", "ru"] as const) {
  test(`a field right after Undo changes the undone theme and keeps the Undo (${locale})`, async ({ page }) => {
    const before = await creditsWithSpeed(page, locale);
    // Undo the speed and at once switch auto scroll off.
    await undoThenClick(page, TOGGLE, '[role="switch"]');
    await expect.poll(() => creditsTheme(page)).toEqual({ on: false, speed: before });
    await expect(page.getByTestId(TOGGLE).getByRole("switch")).toHaveAttribute("aria-checked", "false");
    // One more Undo takes back only the switch.
    await undo(page);
    await expect.poll(() => creditsTheme(page)).toEqual({ on: true, speed: before });
    await expect(page.getByTestId(SPEED).locator('input[type="number"]')).not.toHaveValue("90");
  });

  test(`Reset right after Undo resets the undone theme and keeps the Undo (${locale})`, async ({ page }) => {
    const before = await creditsWithSpeed(page, locale);
    // Undo the speed and at once reset the auto scroll switch.
    await undoThenClick(page, TOGGLE, ".v2-reset");
    await expect.poll(() => creditsTheme(page)).toEqual({ on: false, speed: before });
    // One more Undo takes back only the Reset.
    await undo(page);
    await expect.poll(() => creditsTheme(page)).toEqual({ on: true, speed: before });
  });
}
