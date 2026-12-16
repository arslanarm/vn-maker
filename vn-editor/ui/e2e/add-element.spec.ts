import { expect, test, type Page } from "@playwright/test";

type PaletteState = {
  visualSelectedId: string | null;
  visualEditMode: boolean;
  requestedScreensField: string | null;
  requestedThemeField: string | null;
  snapshot: { theme: unknown; screens: unknown };
  updateTheme: (theme: unknown) => void;
};

function getState(page: Page): Promise<PaletteState> {
  return page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => PaletteState } })
      .__VN_EDITOR_STORE__;
    return store.getState();
  });
}

function snapshotJson(page: Page): Promise<string> {
  return page.evaluate(() => {
    const store = (window as unknown as {
      __VN_EDITOR_STORE__: { getState: () => { snapshot: { theme: unknown; screens: unknown } } };
    }).__VN_EDITOR_STORE__;
    const snapshot = store.getState().snapshot;
    return JSON.stringify({ theme: snapshot.theme, screens: snapshot.screens });
  });
}

function selectedId(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const store = (window as unknown as {
      __VN_EDITOR_STORE__: { getState: () => { visualSelectedId: string | null } };
    }).__VN_EDITOR_STORE__;
    return store.getState().visualSelectedId;
  });
}

async function openScreens(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await expect(page.getByTestId("add-element-palette")).toBeVisible();
}

async function chooseScreen(page: Page, screen: string) {
  await page.getByLabel("Screen", { exact: true }).selectOption(screen);
}

async function insertAndUndo(page: Page, kind: string, expectedSelected: RegExp | string) {
  const before = await snapshotJson(page);
  await page.getByTestId(`palette-add-${kind}`).click();
  if (typeof expectedSelected === "string") {
    await expect.poll(() => selectedId(page)).toBe(expectedSelected);
  } else {
    await expect.poll(() => selectedId(page)).toMatch(expectedSelected);
  }
  const after = await snapshotJson(page);
  expect(after, `${kind} should change the project`).not.toBe(before);
  await page.getByTestId("history-undo").click();
  await expect.poll(() => snapshotJson(page)).toBe(before);
}

test("Add element palette inserts every supported kind as one undo step and selects it", async ({ page }) => {
  await openScreens(page);

  // Title: decoration and a hidden title button.
  await chooseScreen(page, "title");
  await insertAndUndo(page, "title_decoration", /^title\.decoration\.\d+$/);
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => PaletteState } })
      .__VN_EDITOR_STORE__;
    const state = store.getState();
    const theme = state.snapshot.theme as { title: { buttons: Array<{ action: string; show: boolean }> } };
    state.updateTheme({
      ...theme,
      title: {
        ...theme.title,
        buttons: theme.title.buttons.map((button) =>
          button.action === "help" ? { ...button, show: false } : button,
        ),
      },
    });
  });
  await page.getByTestId("palette-action-title_button").selectOption("help");
  await insertAndUndo(page, "title_button", "title.button.help");

  // Splash.
  await chooseScreen(page, "splash");
  await insertAndUndo(page, "splash", "splash.text.new_splash_message");

  // Help section and row.
  await chooseScreen(page, "help");
  await insertAndUndo(page, "help_section", "help.section.new_help_section");
  await insertAndUndo(page, "help_row", /^help\.section\./);

  // Extras: credit page/block, jukebox track and achievement.
  await chooseScreen(page, "extras");
  await insertAndUndo(page, "credit_page", "extras.credits.new_credits_page");
  await insertAndUndo(page, "credit_block", /^extras\.credits\./);
  await page.getByRole("button", { name: "Choose Music track" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "theme.ogg" }).click();
  await dialog.getByRole("button", { name: "Use selected" }).click();
  await insertAndUndo(page, "jukebox_track", "extras.jukebox.track.new_track");
  await insertAndUndo(page, "achievement", "extras.achievement.new_achievement");

  // Game quick button.
  await chooseScreen(page, "game");
  await insertAndUndo(page, "quick_button", "game.quick.button.back");

  // Menu chrome decoration.
  await chooseScreen(page, "settings");
  await insertAndUndo(page, "menu_chrome_decoration", /^menus\.chrome\.decoration\.\d+$/);
});

test("Add element palette shows unsupported kinds disabled with the notice in en and ru", async ({ page }) => {
  await openScreens(page);
  for (const kind of ["custom_element", "new_screen", "nvl", "per_screen_element"]) {
    const button = page.getByTestId(`palette-unsupported-${kind}`);
    await expect(button).toBeVisible();
    await expect(button).toBeDisabled();
    await expect(button).toContainText("Not supported yet");
  }
  await page.getByTestId("language-switch").selectOption("ru");
  for (const kind of ["custom_element", "new_screen", "nvl", "per_screen_element"]) {
    const button = page.getByTestId(`palette-unsupported-${kind}`);
    await expect(button).toBeDisabled();
    await expect(button).toContainText("Пока не поддерживается");
  }
  await expect(page.getByTestId("add-element-palette")).toContainText("Добавить элемент");
});

test("a new achievement opens straight at its condition and shows the unlocks_immediately warning", async ({ page }) => {
  await openScreens(page);
  await chooseScreen(page, "extras");
  await page.getByTestId("palette-add-achievement").click();
  await expect(page.getByRole("heading", { name: "Screens content" })).toBeVisible();
  await expect.poll(() => selectedId(page)).toBe("extras.achievement.new_achievement");
  const achievement = page.locator('[data-screens-field="achievements[3]"]');
  await expect(achievement).toBeVisible();
  const condition = achievement.locator('[data-screens-field="achievements[3].condition"]');
  await expect(condition).toBeVisible();
  await expect(condition.getByRole("button", { name: "+ Condition" })).toBeFocused();
  await expect(achievement).toContainText("unlocks immediately");
  const state = await getState(page);
  expect(state.visualEditMode).toBe(true);
  expect(state.requestedThemeField).toBeNull();
});
