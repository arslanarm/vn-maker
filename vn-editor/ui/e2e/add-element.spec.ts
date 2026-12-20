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

function screensSnapshot(page: Page): Promise<any> {
  return page.evaluate(() => {
    const store = (window as unknown as {
      __VN_EDITOR_STORE__: { getState: () => { snapshot: { screens: unknown } | null } };
    }).__VN_EDITOR_STORE__;
    return store.getState().snapshot?.screens ?? {};
  });
}

async function fillHighlighted(page: Page, value: string): Promise<string> {
  const row = page.locator(".v2-inspector .issue-focus");
  await expect(row).toHaveCount(1);
  const field = row.locator("input, textarea").first();
  await expect(field).toBeVisible();
  await field.fill(value);
  await expect.poll(() => field.inputValue()).toBe(value);
  return (await row.getAttribute("data-setting-path")) ?? "";
}

function requestedScreensField(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const store = (window as unknown as {
      __VN_EDITOR_STORE__: { getState: () => { requestedScreensField: string | null } };
    }).__VN_EDITOR_STORE__;
    return store.getState().requestedScreensField;
  });
}

async function openScreens(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  // The palette lives on the v2 Design panel while nothing is selected.
  await expect(page.getByTestId("v2-empty-design")).toBeVisible();
  await expect(page.getByTestId("add-element-palette")).toBeVisible();
}

async function openScreensDesign(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await expect(page.getByTestId("v2-design-panel")).toBeVisible();
}

async function chooseScreen(page: Page, screen: string) {
  await page.getByTestId(`strip-card-${screen}`).click();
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
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { setVisualSelectedId: (id: string | null) => void } } }).__VN_EDITOR_STORE__;
    store.getState().setVisualSelectedId(null);
  });
  await expect(page.getByTestId("add-element-palette")).toBeVisible();
}

async function undoToBaseline(page: Page, baseline: unknown) {
  const wanted = JSON.stringify(baseline);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    if (JSON.stringify(await screensSnapshot(page)) === wanted) break;
    const undo = page.getByTestId("history-undo");
    if (await undo.isDisabled()) break;
    const current = JSON.stringify(await screensSnapshot(page));
    await undo.click();
    await expect
      .poll(async () => JSON.stringify(await screensSnapshot(page)), `undo step ${attempt}`)
      .not.toBe(current);
  }
  expect(JSON.stringify(await screensSnapshot(page))).toBe(wanted);
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { setVisualSelectedId: (id: string | null) => void } } }).__VN_EDITOR_STORE__;
    store.getState().setVisualSelectedId(null);
  });
  await expect(page.getByTestId("add-element-palette")).toBeVisible();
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

test("Add element palette lists only working items in en and ru", async ({ page }) => {
  await openScreens(page);
  await expect(page.getByTestId("add-element-palette")).toBeVisible();
  await expect(page.getByTestId("palette-unsupported")).toHaveCount(0);
  for (const kind of ["custom_element", "new_screen", "nvl", "per_screen_element"]) {
    await expect(page.getByTestId(`palette-unsupported-${kind}`)).toHaveCount(0);
  }
  await expect(page.getByTestId("add-element-palette")).not.toContainText("Not supported yet");
  await page.getByTestId("language-switch").selectOption("ru");
  await expect(page.getByTestId("add-element-palette")).toContainText("Добавить элемент");
  await expect(page.getByTestId("add-element-palette")).not.toContainText("Пока не поддерживается");
});

test("a new achievement opens its element inspector, not the old Content form", async ({ page }) => {
  await openScreensDesign(page);
  await chooseScreen(page, "extras");
  await page.getByTestId("palette-add-achievement").click();
  const inspector = page.getByTestId("v2-inspector");
  await expect(inspector).toBeVisible();
  await expect(inspector).toHaveAttribute("data-owner", "extras.achievement.new_achievement");
  await expect.poll(() => selectedId(page)).toBe("extras.achievement.new_achievement");
  await expect(page.locator(".screens-content")).toHaveCount(0);
  await expect(page.getByTestId("open-legacy-fields")).toHaveCount(0);
  await expect(page.locator("details.theme-section")).toHaveCount(0);
  await expect.poll(() => requestedScreensField(page)).toBeNull();
  const state = await getState(page);
  expect(state.visualEditMode).toBe(true);
  expect(state.requestedThemeField).toBeNull();
});

test("already-shown title and quick buttons are not offered", async ({ page }) => {
  await openScreens(page);
  const titleSelect = page.getByTestId("palette-action-title_button");
  await expect(titleSelect.locator('option[value="new_game"]')).toHaveCount(0);
  await expect(titleSelect).not.toContainText("already shown");
  await expect(titleSelect).toBeDisabled();
  await expect(titleSelect).toContainText("All added");
  await expect(page.getByTestId("palette-add-title_button")).toBeDisabled();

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
          "back", "backlog", "skip", "auto", "save", "load", "quicksave", "quickload",
          "settings", "show_hotspots", "hint",
        ].map((action) => ({ action, label: null, show: true })),
      },
    });
  });
  await chooseScreen(page, "game");
  const quickSelect = page.getByTestId("palette-action-quick_button");
  await expect(quickSelect).toBeDisabled();
  await expect(quickSelect).not.toContainText("already shown");
  await expect(page.getByTestId("palette-add-quick_button")).toBeDisabled();
  await expect(quickSelect).toContainText("All added");
});

test("help rows and credit blocks go into the focused form section or the preview-selected section", async ({ page }) => {
  await openScreens(page);
  await page.getByRole("button", { name: "Content", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Screens content" })).toBeVisible();
  await chooseScreen(page, "help");

  // Focused first help section: new row goes to help[0], not the last section;
  // adding opens its inspector rather than keeping the old Content form.
  await page.locator('[data-screens-field="help[0]"]').getByLabel("Tab title").focus();
  const beforeHelp = await screensDetails(page);
  await page.getByTestId("palette-add-help_row").click();
  await expect.poll(async () => (await screensDetails(page)).help[0].rows).toBe(beforeHelp.help[0].rows + 1);
  expect((await screensDetails(page)).help[1].rows).toBe(beforeHelp.help[1].rows);
  await expect.poll(() => selectedId(page)).toBe("help.section.keys");
  await expect(page.getByTestId("v2-inspector")).toBeVisible();
  await expect(page.locator(".screens-content")).toHaveCount(0);
  await expect.poll(() => requestedScreensField(page)).toBeNull();
  await page.getByTestId("history-undo").click();
  await expect.poll(async () => (await screensDetails(page)).help[0].rows).toBe(beforeHelp.help[0].rows);
  expect((await screensDetails(page)).help[1].rows).toBe(beforeHelp.help[1].rows);

  // Focused first credits page after adding a second one: new block goes to credits[0].
  await page.getByRole("button", { name: "Content", exact: true }).click();
  await chooseScreen(page, "extras");
  await page.getByTestId("palette-add-credit_page").click();
  await expect.poll(async () => (await screensDetails(page)).credits.length).toBe(2);
  await expect(page.getByTestId("v2-inspector")).toBeVisible();
  await expect.poll(() => requestedScreensField(page)).toBeNull();
  await page.getByRole("button", { name: "Content", exact: true }).click();
  await page.locator('[data-screens-field="credits[0]"]').getByLabel("Page title").focus();
  const beforeCredits = await screensDetails(page);
  await page.getByTestId("palette-add-credit_block").click();
  await expect.poll(async () => (await screensDetails(page)).credits[0].sections).toBe(
    beforeCredits.credits[0].sections + 1,
  );
  expect((await screensDetails(page)).credits[1].sections).toBe(beforeCredits.credits[1].sections);
  await expect(page.getByTestId("v2-inspector")).toBeVisible();
  await page.getByTestId("history-undo").click();
  await expect.poll(async () => (await screensDetails(page)).credits[0].sections).toBe(
    beforeCredits.credits[0].sections,
  );

  // Preview-selected middle help section (after adding a third section): row goes to help[1].
  await page.getByRole("button", { name: "Content", exact: true }).click();
  await chooseScreen(page, "help");
  await page.getByTestId("palette-add-help_section").click();
  await expect.poll(async () => (await screensDetails(page)).help.length).toBe(3);
  await expect(page.getByTestId("v2-inspector")).toBeVisible();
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
  await page.getByRole("button", { name: "Content", exact: true }).click();
  await expect(page.getByTestId("palette-add-help_row")).toBeVisible();
  const beforePreview = await screensDetails(page);
  await page.getByTestId("palette-add-help_row").click();
  await expect.poll(async () => (await screensDetails(page)).help[1].rows).toBe(beforePreview.help[1].rows + 1);
  const afterPreview = await screensDetails(page);
  expect(afterPreview.help[0].rows).toBe(beforePreview.help[0].rows);
  expect(afterPreview.help[2].rows).toBe(beforePreview.help[2].rows);
  await expect(page.getByTestId("v2-inspector")).toBeVisible();
  await expect.poll(() => selectedId(page)).toBe("help.section.tips");
});

async function pointOnPreview(page: Page, fx: number, fy: number) {
  const overlay = page.getByTestId("visual-overlay");
  const box = await overlay.boundingBox();
  if (!box) throw new Error("visual overlay has no box");
  return { x: box.x + box.width * fx, y: box.y + box.height * fy };
}

test("F1: Content workspace -> adding a Help section opens its inspector; preview clicks keep the Help palette", async ({ page }) => {
  await openScreens(page);
  await page.getByRole("button", { name: "Content", exact: true }).click();
  await chooseScreen(page, "help");
  await page.getByTestId("palette-add-help_section").click();
  await expect(page.getByTestId("v2-inspector")).toBeVisible();
  await expect(page.locator(".screens-content")).toHaveCount(0);
  await expect(page.getByTestId("strip-card-help")).toHaveClass(/active/);
  await expect.poll(() => selectedId(page)).toBe("help.section.new_help_section");
  await expect.poll(() => requestedScreensField(page)).toBeNull();
  await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-supported", "1");

  // Back to the Content workspace; clicking Help rows in the preview selects them.
  await page.getByRole("button", { name: "Content", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Screens content" })).toBeVisible();
  const row = (await page.frameLocator('iframe[title="player-preview"]').locator('[data-mock-help-row="0"]').boundingBox())!;
  await page.mouse.click(row.x + row.width / 2, row.y + row.height / 2);
  await expect.poll(() => selectedId(page)).toBe("help.rows");
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "help.rows");

  // The preview and palette stay on Help; no old form opens over the workspace.
  await expect(page.getByTestId("open-legacy-fields")).toHaveCount(0);
  await expect(page.locator("details.theme-section")).toHaveCount(0);
  await expect(page.getByTestId("strip-card-help")).toHaveClass(/active/);
  await expect(page.getByTestId("palette-add-help_section")).toBeVisible();
  await expect(page.getByTestId("palette-add-help_row")).toBeVisible();
  await expect(page.getByTestId("palette-add-title_button")).toHaveCount(0);
  await expect(page.getByTestId("palette-add-menu_chrome_decoration")).toBeVisible();

  // The newly added Help section (help[2]) was the selected section; its row goes there.
  const before = await screensDetails(page);
  await page.getByTestId("palette-add-help_row").click();
  await expect.poll(async () => (await screensDetails(page)).help[2].rows).toBe(before.help[2].rows + 1);
  const after = await screensDetails(page);
  expect(after.help[0].rows).toBe(before.help[0].rows);
  expect(after.help[1].rows).toBe(before.help[1].rows);
  await expect.poll(() => selectedId(page)).toBe("help.section.new_help_section");
  await expect(page.getByTestId("strip-card-help")).toHaveClass(/active/);
  await expect(page.getByTestId("v2-inspector")).toBeVisible();
  await expect.poll(() => requestedScreensField(page)).toBeNull();
});

test("F1: preview clicks in Credits/Extras, Save, Load and Options keep their own screen and palette", async ({ page }) => {
  await openScreens(page);
  await page.getByRole("button", { name: "Content", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Screens content" })).toBeVisible();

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
    await expect(page.getByTestId(`strip-card-${item.screen}`)).toHaveClass(/active/);
    await expect(page.getByTestId(item.add)).toBeVisible();
    await expect(page.getByTestId("palette-add-title_button")).toHaveCount(0);
  }
});

test("F1: every content add kind opens its element inspector, not the Content editor", async ({ page }) => {
  await openScreensDesign(page);
  const cases: Array<{ screen: string; kind: string; id: RegExp | string; audio?: boolean }> = [
    { screen: "splash", kind: "splash", id: /^splash\.text\./ },
    { screen: "help", kind: "help_section", id: "help.section.new_help_section" },
    { screen: "help", kind: "help_row", id: /^help\.section\./ },
    { screen: "extras", kind: "credit_page", id: "extras.credits.new_credits_page" },
    { screen: "extras", kind: "credit_block", id: /^extras\.credits\./ },
    { screen: "extras", kind: "jukebox_track", id: /^extras\.jukebox\.track\./, audio: true },
    { screen: "extras", kind: "achievement", id: /^extras\.achievement\./ },
  ];
  for (const item of cases) {
    await chooseScreen(page, item.screen);
    if (item.audio) {
      await page.getByRole("button", { name: "Choose Music track" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("button", { name: "theme.ogg" }).click();
      await dialog.getByRole("button", { name: "Use selected" }).click();
    }
    await page.getByTestId(`palette-add-${item.kind}`).click();
    const inspector = page.getByTestId("v2-inspector");
    await expect(inspector, item.kind).toBeVisible();
    if (typeof item.id === "string") {
      await expect.poll(() => selectedId(page), item.kind).toBe(item.id);
    } else {
      await expect.poll(() => selectedId(page), item.kind).toMatch(item.id);
    }
    const selected = await selectedId(page);
    await expect(inspector, item.kind).toHaveAttribute("data-owner", selected!);
    await expect(page.locator(".screens-content"), item.kind).toHaveCount(0);
    await expect(page.getByTestId("open-legacy-fields"), item.kind).toHaveCount(0);
    await expect(page.locator("details.theme-section"), item.kind).toHaveCount(0);
    await expect(page.getByTestId("v2-design-panel"), item.kind).toBeVisible();
    await expect.poll(() => requestedScreensField(page), item.kind).toBeNull();
    await page.evaluate(() => {
      const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { setVisualSelectedId: (id: string | null) => void } } }).__VN_EDITOR_STORE__;
      store.getState().setVisualSelectedId(null);
    });
    await expect(page.getByTestId("add-element-palette"), item.kind).toBeVisible();
  }
});

test("F2: choosing another screen clears an inspector for the previous screen", async ({ page }) => {
  await openScreensDesign(page);
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { setVisualSelectedId: (id: string | null) => void } } }).__VN_EDITOR_STORE__;
    store.getState().setVisualSelectedId("title.title");
  });
  await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", "title.title");
  await chooseScreen(page, "game");
  await expect(page.getByTestId("v2-inspector")).toHaveCount(0);
  await expect.poll(() => selectedId(page)).toBeNull();
  await expect(page.getByTestId("strip-card-game")).toHaveClass(/active/);
  await expect(page.getByTestId("palette-add-quick_button")).toBeVisible();
});

test("F3: Undo after Add element clears the removed element's inspector", async ({ page }) => {
  await openScreensDesign(page);
  await chooseScreen(page, "game");
  await page.getByTestId("palette-add-quick_button").click();
  await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", "game.quick.button.back");
  await page.getByTestId("history-undo").click();
  await expect(page.getByTestId("v2-inspector")).toHaveCount(0);
  await expect.poll(() => selectedId(page)).toBeNull();
  await expect(page.getByTestId("add-element-palette")).toBeVisible();
});

test("F1: editing the highlighted inspector field changes the newly added record, not an earlier one", async ({ page }) => {
  await openScreensDesign(page);

  // Splash message.
  await chooseScreen(page, "splash");
  const splashBaseline = await screensSnapshot(page);
  const splashBefore = splashBaseline.splash as Array<{ text: string }>;
  await page.getByTestId("palette-add-splash").click();
  expect(await fillHighlighted(page, "New splash text")).toBe("splash[].text");
  let screens = await screensSnapshot(page);
  expect(screens.splash.at(-1).text).toBe("New splash text");
  expect(screens.splash.slice(0, -1)).toEqual(splashBefore);
  await undoToBaseline(page, splashBaseline);

  // Help section (new section, first row).
  await chooseScreen(page, "help");
  const helpBaseline = await screensSnapshot(page);
  const helpBefore = helpBaseline.help as Array<{ rows: Array<{ keys: string; action: string }> }>;
  await page.getByTestId("palette-add-help_section").click();
  expect(await fillHighlighted(page, "New section key")).toBe("help[].rows[].keys");
  screens = await screensSnapshot(page);
  expect(screens.help.at(-1).rows[0].keys).toBe("New section key");
  expect(screens.help.slice(0, -1)).toEqual(helpBefore);
  await undoToBaseline(page, helpBaseline);

  // Help row (a later row in the last section; value and highlight survive 1.8s).
  await chooseScreen(page, "help");
  const rowBaseline = await screensSnapshot(page);
  const rowBefore = rowBaseline.help as Array<{ rows: Array<{ keys: string; action: string }> }>;
  await page.getByTestId("palette-add-help_row").click();
  const helpRow = page.locator(".v2-inspector .issue-focus");
  expect(await fillHighlighted(page, "Added row key")).toBe("help[].rows[].keys");
  await page.waitForTimeout(2000);
  await expect(helpRow.locator("input, textarea").first()).toHaveValue("Added row key");
  await expect(helpRow).toHaveCount(1);
  screens = await screensSnapshot(page);
  const lastSection = screens.help.at(-1)!;
  const addedRow = rowBefore.at(-1)!.rows.length;
  expect(lastSection.rows[addedRow].keys).toBe("Added row key");
  expect(lastSection.rows.slice(0, addedRow)).toEqual(rowBefore.at(-1)!.rows);
  expect(screens.help.slice(0, -1)).toEqual(rowBefore.slice(0, -1));
  await undoToBaseline(page, rowBaseline);

  // Credits page.
  await chooseScreen(page, "extras");
  const creditsBaseline = await screensSnapshot(page);
  const creditsBefore = creditsBaseline.credits as Array<{ title: string; sections: Array<{ heading: string; body: string }> }>;
  await page.getByTestId("palette-add-credit_page").click();
  expect(await fillHighlighted(page, "Added page title")).toBe("credits[].title");
  screens = await screensSnapshot(page);
  expect(screens.credits.at(-1).title).toBe("Added page title");
  expect(screens.credits.slice(0, -1)).toEqual(creditsBefore);
  await undoToBaseline(page, creditsBaseline);

  // Credits block (new block in the last page).
  await chooseScreen(page, "extras");
  const blockBaseline = await screensSnapshot(page);
  const blockBefore = blockBaseline.credits as Array<{ title: string; sections: Array<{ heading: string; body: string }> }>;
  await page.getByTestId("palette-add-credit_block").click();
  expect(await fillHighlighted(page, "Added block heading")).toBe("credits[].sections[].heading");
  screens = await screensSnapshot(page);
  const pageNow = screens.credits.at(-1)!;
  const addedBlock = blockBefore.at(-1)!.sections.length;
  expect(pageNow.sections[addedBlock].heading).toBe("Added block heading");
  expect(pageNow.sections.slice(0, addedBlock)).toEqual(blockBefore.at(-1)!.sections);
  expect(screens.credits.slice(0, -1)).toEqual(blockBefore.slice(0, -1));
  await undoToBaseline(page, blockBaseline);

  // Jukebox track.
  await chooseScreen(page, "extras");
  const trackBaseline = await screensSnapshot(page);
  const tracksBefore = trackBaseline.jukebox.tracks as Array<{ title: string }>;
  await page.getByRole("button", { name: "Choose Music track" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "theme.ogg" }).click();
  await dialog.getByRole("button", { name: "Use selected" }).click();
  await page.getByTestId("palette-add-jukebox_track").click();
  expect(await fillHighlighted(page, "Added track title")).toBe("jukebox.tracks[].title");
  screens = await screensSnapshot(page);
  expect(screens.jukebox.tracks.at(-1).title).toBe("Added track title");
  expect(screens.jukebox.tracks.slice(0, -1)).toEqual(tracksBefore);
  await undoToBaseline(page, trackBaseline);

  // Achievement (the name row is highlighted after adding).
  await chooseScreen(page, "extras");
  const achievementsBefore = (await screensSnapshot(page)).achievements as Array<{ title: string; description: string }>;
  await page.getByTestId("palette-add-achievement").click();
  const achievementRow = page.locator(".v2-inspector .issue-focus");
  await expect(achievementRow).toHaveAttribute("data-setting-path", "achievements[].title");
  await expect(page.locator(".v2-inspector").getByRole("heading", { name: /Achievement \d+ of \d+/ })).toBeVisible();
  expect(await fillHighlighted(page, "Added achievement name")).toBe("achievements[].title");
  screens = await screensSnapshot(page);
  expect(screens.achievements.at(-1).title).toBe("Added achievement name");
  expect(screens.achievements.slice(0, -1)).toEqual(achievementsBefore);
  await expect(page.getByTestId("open-condition-editor")).toBeVisible();
});

test("F1: Problems content targets with index > 0 edit the indexed record", async ({ page }) => {
  await openScreensDesign(page);
  const screens = await screensSnapshot(page);
  expect(screens.credits[0].sections.length).toBeGreaterThan(2);

  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    store.getState().focusIssue({ kind: "screens_invalid", field: "credits[0].sections[2].body", severity: "warning", message: "probe" });
  });
  const inspector = page.getByTestId("v2-inspector");
  await expect(inspector).toHaveAttribute("data-owner", "extras.credits.main");
  const bodyRow = inspector.locator('[data-setting-path="credits[].sections[].body"].issue-focus');
  await expect(bodyRow).toHaveCount(1);
  const body = bodyRow.locator("input, textarea").first();
  await expect(body).toHaveValue(screens.credits[0].sections[2].body);
  await body.fill("Edited third credit body");
  await expect.poll(async () => (await screensSnapshot(page)).credits[0].sections[2].body).toBe("Edited third credit body");
  const afterCredits = await screensSnapshot(page);
  expect(afterCredits.credits[0].sections[0].body).toBe(screens.credits[0].sections[0].body);

  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    store.getState().focusIssue({ kind: "screens_invalid", field: "help[0].rows[3].action", severity: "warning", message: "probe" });
  });
  await expect(inspector).toHaveAttribute("data-owner", "help.section.keys");
  const actionRow = inspector.locator('[data-setting-path="help[].rows[].action"].issue-focus');
  await expect(actionRow).toHaveCount(1);
  const action = actionRow.locator("input, textarea").first();
  await expect(action).toHaveValue(screens.help[0].rows[3].action);
  await action.fill("Edited fourth help action");
  await expect.poll(async () => (await screensSnapshot(page)).help[0].rows[3].action).toBe("Edited fourth help action");
  const afterHelp = await screensSnapshot(page);
  expect(afterHelp.help[0].rows[0].action).toBe(screens.help[0].rows[0].action);
});

test("F1: All settings edits the selected achievement and opens the condition builder, never a string field", async ({ page }) => {
  await openScreensDesign(page);
  await chooseScreen(page, "extras");
  await page.getByTestId("palette-add-achievement").click();
  const before = await screensSnapshot(page);
  const newAchievement = before.achievements.at(-1);
  await page.getByTestId("open-all-settings").click();
  await expect(page.getByTestId("v2-all-settings")).toBeVisible();
  const titleRow = page.locator('.v2-all-settings [data-setting-path="achievements[].title"]');
  await expect(titleRow.locator("input, textarea").first()).toHaveValue(newAchievement.title);
  await titleRow.locator("input, textarea").first().fill("All settings name");
  await expect.poll(async () => (await screensSnapshot(page)).achievements.at(-1).title).toBe("All settings name");
  expect((await screensSnapshot(page)).achievements[0].title).toBe(before.achievements[0].title);

  const conditionRow = page.locator('.v2-all-settings [data-setting-path="achievements[].condition"]');
  await expect(conditionRow.locator("input, textarea")).toHaveCount(0);
  const button = conditionRow.getByRole("button", { name: /condition/i });
  await expect(button).toBeVisible();
  await button.click();
  await expect(page.getByRole("heading", { name: "Screens content" })).toBeVisible();
  const last = (await screensSnapshot(page)).achievements.length - 1;
  await expect(page.locator(`[data-screens-field="achievements[${last}]"]`)).toHaveClass(/focused/);
  const conditionField = page.locator(`[data-screens-field="achievements[${last}].condition"]`);
  await expect(conditionField).toBeVisible();
  await expect(conditionField.locator(":focus")).toHaveCount(1);
  const condition = await page.evaluate((index) => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { snapshot: { screens: any } } } }).__VN_EDITOR_STORE__;
    return store.getState().snapshot.screens.achievements[index].condition;
  }, last);
  expect(typeof condition).toBe("object");
});

test("F1 r2: Undo resets a stale row index and selecting another section shows its own values", async ({ page }) => {
  await openScreensDesign(page);
  await chooseScreen(page, "help");
  const before = await screensSnapshot(page);
  const sectionIndex = before.help.length - 1;
  const newRow = before.help[sectionIndex].rows.length;

  // New row: editing changes it; after Undo the inspector falls back to the
  // first existing row instead of remembering the removed row index.
  await page.getByTestId("palette-add-help_row").click();
  await expect(page.getByTestId("v2-inspector")).toBeVisible();
  expect(await fillHighlighted(page, "Added row key")).toBe("help[].rows[].keys");
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if ((await screensSnapshot(page)).help[sectionIndex].rows.length === before.help[sectionIndex].rows.length) break;
    const current = JSON.stringify(await screensSnapshot(page));
    await page.getByTestId("history-undo").click();
    await expect
      .poll(async () => JSON.stringify(await screensSnapshot(page)), `undo step ${attempt}`)
      .not.toBe(current);
  }
  expect((await screensSnapshot(page)).help[sectionIndex].rows.length).toBe(before.help[sectionIndex].rows.length);
  const keyField = page.locator(".v2-inspector .v2-setting-row").filter({ hasText: "Key" }).locator("input, textarea").first();
  await expect(keyField).toHaveValue(before.help[sectionIndex].rows[0].keys);
  const actionField = page.locator(".v2-inspector .v2-setting-row").filter({ hasText: "What it does" }).locator("input, textarea").first();
  await expect(actionField).toHaveValue(before.help[sectionIndex].rows[0].action);
  await keyField.fill("First row edited");
  await expect.poll(async () => (await screensSnapshot(page)).help[sectionIndex].rows[0].keys).toBe("First row edited");
  const afterUndo = await screensSnapshot(page);
  expect(afterUndo.help[sectionIndex].rows.length).toBe(before.help[sectionIndex].rows.length);
  expect(afterUndo.help[sectionIndex].rows[newRow]).toBeUndefined();

  // Problems opens a concrete row of one section; choosing another section
  // clears that hint and shows/edits the other section's first row.
  const baseline = before.help[0].rows[0];
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    store.getState().focusIssue({ kind: "screens_invalid", field: "help[0].rows[3].action", severity: "warning", message: "probe" });
  });
  const actionRow = page.locator('.v2-inspector [data-setting-path="help[].rows[].action"].issue-focus');
  await expect(actionRow.locator("input, textarea").first()).toHaveValue(before.help[0].rows[3].action);
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { setVisualSelectedId: (id: string | null) => void } } }).__VN_EDITOR_STORE__;
    store.getState().setVisualSelectedId("help.section.tips");
  });
  await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", "help.section.tips");
  const tipsKey = page.locator(".v2-inspector .v2-setting-row").filter({ hasText: "Key" }).locator("input, textarea").first();
  await expect(tipsKey).toHaveValue("First row edited");
  await tipsKey.fill("Tips row edited");
  await expect.poll(async () => (await screensSnapshot(page)).help[1].rows[0].keys).toBe("Tips row edited");
  const afterSwitch = await screensSnapshot(page);
  expect(afterSwitch.help[0].rows[0]).toEqual(baseline);
  expect(afterSwitch.help[0].rows[3].action).toBe(before.help[0].rows[3].action);
});

test("F1 r2: All settings keeps the new help row / credit block record", async ({ page }) => {
  await openScreensDesign(page);
  await chooseScreen(page, "help");
  const helpBefore = await screensSnapshot(page);
  const sectionIndex = helpBefore.help.length - 1;
  const rowIndex = helpBefore.help[sectionIndex].rows.length;
  await page.getByTestId("palette-add-help_row").click();
  await page.getByTestId("open-all-settings").click();
  await expect(page.getByTestId("v2-all-settings")).toBeVisible();
  const keyRow = page.locator('.v2-all-settings [data-setting-path="help[].rows[].keys"]');
  const keyInput = keyRow.locator("input, textarea").first();
  await expect(keyInput).toHaveValue("Enter");
  await keyInput.fill("All settings key");
  await expect.poll(async () => (await screensSnapshot(page)).help[sectionIndex].rows[rowIndex].keys).toBe("All settings key");
  const helpAfter = await screensSnapshot(page);
  expect(helpAfter.help[sectionIndex].rows.slice(0, rowIndex)).toEqual(helpBefore.help[sectionIndex].rows);
  await page.getByTestId("close-all-settings").click();

  await chooseScreen(page, "extras");
  const creditsBefore = await screensSnapshot(page);
  const pageIndex = creditsBefore.credits.length - 1;
  const blockIndex = creditsBefore.credits[pageIndex].sections.length;
  await page.getByTestId("palette-add-credit_block").click();
  await page.getByTestId("open-all-settings").click();
  await expect(page.getByTestId("v2-all-settings")).toBeVisible();
  const headingRow = page.locator('.v2-all-settings [data-setting-path="credits[].sections[].heading"]');
  const headingInput = headingRow.locator("input, textarea").first();
  await expect(headingInput).toHaveValue("Heading");
  await headingInput.fill("All settings heading");
  await expect.poll(async () => (await screensSnapshot(page)).credits[pageIndex].sections[blockIndex].heading).toBe("All settings heading");
  const creditsAfter = await screensSnapshot(page);
  expect(creditsAfter.credits[pageIndex].sections.slice(0, blockIndex)).toEqual(creditsBefore.credits[pageIndex].sections);
});

test("F1 r2: Problems achievement icon and hidden open All settings with the row highlighted", async ({ page }) => {
  await openScreensDesign(page);
  for (const [field, row, description] of [
    ["achievements[0].icon", "achievements[].icon", "rooftop_talk"],
    ["achievements[2].hidden", "achievements[].hidden", "secret_note"],
  ] as const) {
    await page.evaluate((f) => {
      const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
      store.getState().focusIssue({ kind: "screens_invalid", field: f, severity: "warning", message: "probe" });
    }, field);
    await expect(page.getByTestId("v2-all-settings")).toBeVisible();
    const highlighted = page.locator(`.v2-all-settings [data-setting-path="${row}"].issue-focus`);
    await expect(highlighted).toHaveCount(1);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { visualSelectedId: string | null } } }).__VN_EDITOR_STORE__.getState().visualSelectedId)).toBe(`extras.achievement.${description}`);
    await expect(page.locator(".v2-inspector")).toHaveCount(0);
    await page.getByTestId("close-all-settings").click().catch(() => {});
  }
});
