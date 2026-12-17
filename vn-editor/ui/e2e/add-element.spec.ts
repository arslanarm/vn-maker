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
  await page.getByTestId("open-legacy-fields").click();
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
  await expect(page.locator(".theme-forms")).toHaveCount(0);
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
  const point = await pointOnPreview(page, 0.5, 0.55);
  await page.mouse.click(point.x, point.y);
  await expect.poll(() => selectedId(page)).toBe("help.rows");
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "help.rows");

  // The preview and palette stay on Help; no old form opens over the workspace.
  await expect(page.locator(".theme-forms")).toHaveCount(0);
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
    await expect(page.locator(".theme-forms"), item.kind).toHaveCount(0);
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
