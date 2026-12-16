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

function screensDetails(page: Page): Promise<{
  help: Array<{ rows: number }>;
  credits: Array<{ sections: number }>;
}> {
  return page.evaluate(() => {
    const store = (window as unknown as {
      __VN_EDITOR_STORE__: {
        getState: () => {
          snapshot: {
            screens: {
              help?: Array<{ rows?: unknown[] }>;
              credits?: Array<{ sections?: unknown[] }>;
            } | null;
          };
        };
      };
    }).__VN_EDITOR_STORE__;
    const screens = store.getState().snapshot.screens;
    return {
      help: (screens?.help ?? []).map((section) => ({ rows: section.rows?.length ?? 0 })),
      credits: (screens?.credits ?? []).map((page) => ({ sections: page.sections?.length ?? 0 })),
    };
  });
}

function requestedScreensField(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const store = (window as unknown as {
      __VN_EDITOR_STORE__: { getState: () => { requestedScreensField: string | null } };
    }).__VN_EDITOR_STORE__;
    return store.getState().requestedScreensField;
  });
}

test("already-visible title and quick buttons are marked and choosing one shows the already-shown notice", async ({ page }) => {
  await openScreens(page);

  const titleSelect = page.getByTestId("palette-action-title_button");
  const newGame = titleSelect.locator('option[value="new_game"]');
  await expect(newGame).toBeDisabled();
  await expect(newGame).toContainText("already shown");
  await expect(newGame).toHaveAttribute("title", /already shown/);

  const beforeTitle = await snapshotJson(page);
  await page.getByTestId("palette-add-title_button").click();
  await expect.poll(() => selectedId(page)).toBe("title.button.new_game");
  await expect(page.getByRole("status")).toContainText("This button is already shown");
  expect(await snapshotJson(page)).toBe(beforeTitle);
  await page.getByRole("status").getByRole("button", { name: "Dismiss" }).click();

  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => PaletteState } })
      .__VN_EDITOR_STORE__;
    const state = store.getState();
    const theme = state.snapshot.theme as {
      quick_bar?: { buttons?: Array<{ action: string; label: string | null; show: boolean }> };
    };
    state.updateTheme({
      ...(theme as Record<string, unknown>),
      quick_bar: {
        ...(theme.quick_bar ?? {}),
        buttons: [
          "back",
          "backlog",
          "skip",
          "auto",
          "save",
          "load",
          "quicksave",
          "quickload",
          "settings",
          "show_hotspots",
          "hint",
        ].map((action) => ({ action, label: null, show: true })),
      },
    });
  });
  await chooseScreen(page, "game");
  const quickSelect = page.getByTestId("palette-action-quick_button");
  const backOption = quickSelect.locator('option[value="back"]');
  const backlogOption = quickSelect.locator('option[value="backlog"]');
  await expect(backOption).toBeDisabled();
  await expect(backOption).toContainText("already shown");
  await expect(backOption).toHaveAttribute("title", /already shown/);
  await expect(backlogOption).toBeDisabled();
  await expect(backlogOption).toContainText("already shown");

  const beforeQuick = await snapshotJson(page);
  await page.getByTestId("palette-add-quick_button").click();
  await expect.poll(() => selectedId(page)).toBe("game.quick.button.back");
  await expect(page.getByRole("status")).toContainText("This button is already shown");
  expect(await snapshotJson(page)).toBe(beforeQuick);
});

test("help rows and credit blocks go into the focused form section or the preview-selected section", async ({ page }) => {
  await openScreens(page);
  await page.getByRole("button", { name: "Content", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Screens content" })).toBeVisible();
  await chooseScreen(page, "help");

  // Focused first help section: new row goes to help[0], not the last section.
  await page.locator('[data-screens-field="help[0]"]').getByLabel("Tab title").focus();
  const beforeHelp = await screensDetails(page);
  await page.getByTestId("palette-add-help_row").click();
  await expect.poll(async () => (await screensDetails(page)).help[0].rows).toBe(beforeHelp.help[0].rows + 1);
  expect((await screensDetails(page)).help[1].rows).toBe(beforeHelp.help[1].rows);
  await expect.poll(() => selectedId(page)).toBe("help.section.keys");
  await expect(page.locator(`[data-screens-field="help[0].rows[${beforeHelp.help[0].rows}]"]`)).toHaveClass(/focused/);
  await expect.poll(() => requestedScreensField(page)).toBeNull();
  await page.getByTestId("history-undo").click();
  await expect.poll(async () => (await screensDetails(page)).help[0].rows).toBe(beforeHelp.help[0].rows);
  expect((await screensDetails(page)).help[1].rows).toBe(beforeHelp.help[1].rows);

  // Focused first credits page after adding a second one: new block goes to credits[0].
  await chooseScreen(page, "extras");
  await page.getByTestId("palette-add-credit_page").click();
  await expect.poll(async () => (await screensDetails(page)).credits.length).toBe(2);
  // Wait for the insertion's rAF focus request to settle before moving focus
  // to page 0; otherwise that pending frame can steal focus back to page 1.
  const newCreditPage = page.locator('[data-screens-field="credits[1]"]');
  await expect(newCreditPage).toHaveClass(/focused/);
  await expect.poll(() => requestedScreensField(page)).toBeNull();
  await page.locator('[data-screens-field="credits[0]"]').getByLabel("Page title").focus();
  const beforeCredits = await screensDetails(page);
  await page.getByTestId("palette-add-credit_block").click();
  await expect.poll(async () => (await screensDetails(page)).credits[0].sections).toBe(
    beforeCredits.credits[0].sections + 1,
  );
  expect((await screensDetails(page)).credits[1].sections).toBe(beforeCredits.credits[1].sections);
  await page.getByTestId("history-undo").click();
  await expect.poll(async () => (await screensDetails(page)).credits[0].sections).toBe(
    beforeCredits.credits[0].sections,
  );

  // Preview-selected middle help section (after adding a third section): row goes to help[1].
  await chooseScreen(page, "help");
  await page.getByTestId("palette-add-help_section").click();
  await expect.poll(async () => (await screensDetails(page)).help.length).toBe(3);
  const newHelpSection = page.locator('[data-screens-field="help[2]"]');
  await expect(newHelpSection).toHaveClass(/focused/);
  await expect.poll(() => requestedScreensField(page)).toBeNull();
  await page.evaluate(() => {
    const store = (window as unknown as {
      __VN_EDITOR_STORE__: { getState: () => { setVisualSelectedId: (id: string | null) => void } };
    }).__VN_EDITOR_STORE__;
    store.getState().setVisualSelectedId("help.section.tips");
  });
  await expect.poll(() => selectedId(page)).toBe("help.section.tips");
  await page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null;
    active?.blur();
  });
  const beforePreview = await screensDetails(page);
  await page.getByTestId("palette-add-help_row").click();
  await expect.poll(async () => (await screensDetails(page)).help[1].rows).toBe(beforePreview.help[1].rows + 1);
  const afterPreview = await screensDetails(page);
  expect(afterPreview.help[0].rows).toBe(beforePreview.help[0].rows);
  expect(afterPreview.help[2].rows).toBe(beforePreview.help[2].rows);
  await expect.poll(() => selectedId(page)).toBe("help.section.tips");
});

async function pointOnPreview(page: Page, fx: number, fy: number) {
  const overlay = page.getByTestId("visual-overlay");
  const box = await overlay.boundingBox();
  if (!box) throw new Error("visual overlay has no box");
  return { x: box.x + box.width * fx, y: box.y + box.height * fy };
}

test("F1: Content workspace -> clicking Help in the preview keeps Help screen/palette and inserts the row into the selected section", async ({ page }) => {
  await openScreens(page);
  await chooseScreen(page, "help");
  await page.getByTestId("palette-add-help_section").click();
  await expect(page.getByRole("heading", { name: "Screens content" })).toBeVisible();
  await expect(page.getByLabel("Screen", { exact: true })).toHaveValue("help");
  await expect.poll(() => selectedId(page)).toBe("help.section.new_help_section");
  await expect(page.locator('[data-screens-field="help[2]"]')).toHaveClass(/focused/);
  await expect.poll(() => requestedScreensField(page)).toBeNull();
  await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-supported", "1");

  // Click the help rows area in the preview (same repro as QA F1).
  const point = await pointOnPreview(page, 0.5, 0.55);
  await page.mouse.click(point.x, point.y);
  await expect.poll(() => selectedId(page)).toBe("help.rows");
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "help.rows");

  // The Design form opens, but the preview and palette must stay on Help.
  await expect(page.locator(".theme-forms")).toBeVisible();
  await expect(page.getByLabel("Screen", { exact: true })).toHaveValue("help");
  await expect(page.getByTestId("palette-add-help_section")).toBeVisible();
  await expect(page.getByTestId("palette-add-help_row")).toBeVisible();
  await expect(page.getByTestId("palette-add-title_button")).toHaveCount(0);
  await expect(page.getByTestId("palette-add-menu_chrome_decoration")).toBeVisible();

  // The newly added Help section (help[2]) was the selected section; the row goes there.
  const before = await screensDetails(page);
  await page.getByTestId("palette-add-help_row").click();
  await expect.poll(async () => (await screensDetails(page)).help[2].rows).toBe(before.help[2].rows + 1);
  const after = await screensDetails(page);
  expect(after.help[0].rows).toBe(before.help[0].rows);
  expect(after.help[1].rows).toBe(before.help[1].rows);
  await expect.poll(() => selectedId(page)).toBe("help.section.new_help_section");
  await expect(page.getByLabel("Screen", { exact: true })).toHaveValue("help");
  await expect(page.getByRole("heading", { name: "Screens content" })).toBeVisible();
  await expect(page.locator(`[data-screens-field="help[2].rows[${before.help[2].rows}]"]`)).toHaveClass(/focused/);
  await expect.poll(() => requestedScreensField(page)).toBeNull();
});

test("F1: preview clicks in Credits/Extras, Save, Load and Options keep their own screen and palette", async ({ page }) => {
  await openScreens(page);
  await page.getByRole("button", { name: "Content", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Screens content" })).toBeVisible();
  await page.getByTestId("visual-edit-toggle").click();

  const cases: Array<{ screen: string; x: number; y: number; add: string }> = [
    { screen: "extras", x: 0.5, y: 0.5, add: "palette-add-credit_page" },
    { screen: "save", x: 0.5, y: 0.45, add: "palette-add-menu_chrome_decoration" },
    { screen: "load", x: 0.5, y: 0.45, add: "palette-add-menu_chrome_decoration" },
    { screen: "settings", x: 0.5, y: 0.19, add: "palette-add-menu_chrome_decoration" },
  ];
  for (const item of cases) {
    await chooseScreen(page, item.screen);
    await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-supported", "1");
    const point = await pointOnPreview(page, item.x, item.y);
    await page.mouse.click(point.x, point.y);
    await expect(page.getByLabel("Screen", { exact: true })).toHaveValue(item.screen);
    await expect(page.getByTestId(item.add)).toBeVisible();
    await expect(page.getByTestId("palette-add-title_button")).toHaveCount(0);
  }
});
