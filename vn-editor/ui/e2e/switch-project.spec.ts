import { expect, test, type Page } from "@playwright/test";

// From an open project to another one: the menu at the novel's name, the
// question about unsaved edits, the end of the tutorial (#c5j9v4ns).

const TEXT = {
  en: { items: ["New project…", "Open…", "Own", "Back to start screen"], recent: "Recent", title: "Save changes to “Крыша”?", message: "If you don't save, your changes will be lost.", buttons: ["Save", "Don't save", "Cancel"], own: "Make your own project" },
  ru: { items: ["Новый проект…", "Открыть…", "Own", "На стартовый экран"], recent: "Недавние", title: "Сохранить изменения в «Крыша»?", message: "Если не сохранить, правки будут потеряны.", buttons: ["Сохранить", "Не сохранять", "Отмена"], own: "Создать свой проект" },
} as const;
type Win = { __VN_EDITOR_STORE__: { getState: () => any; setState: (state: object) => void } };

const store = <T>(page: Page, read: (state: any) => T) =>
  page.evaluate(`(${read.toString()})(window.__VN_EDITOR_STORE__.getState())`) as Promise<T>;
const name = (page: Page) => page.getByTestId("project-title");
const button = (page: Page) => page.getByTestId("project-menu-button");
const dialog = (page: Page) => page.getByTestId("confirm-dialog");
const editTitle = (page: Page) => page.evaluate(() => {
  const state = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
  state.renameScene(state.sceneId, "Edited");
});

/** A project "Own" made before, and the demo open. */
async function openDemo(page: Page, locale: "en" | "ru" = "en") {
  await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
  await page.goto("/");
  await page.getByTestId("welcome-new-empty").click();
  await page.getByTestId("welcome-title").fill("Own");
  await page.getByTestId("welcome-title").press("Enter");
  await expect(name(page)).toHaveText("Own");
  await page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().openPath("demo"));
  await expect(name(page)).toHaveText("Крыша");
  await expect.poll(() => store(page, (state) => state.editingBlocked)).toBe(false);
}
async function choose(page: Page, item: string) {
  await button(page).click();
  await page.getByTestId(item).click();
}

for (const locale of ["en", "ru"] as const) {
  const text = TEXT[locale];

  test(`the menu at the project's name works with mouse and keyboard (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    await expect(page.getByRole("heading", { level: 1, name: "Крыша" })).toBeVisible();
    await button(page).focus();
    for (const key of ["Enter", "Space", "ArrowDown"]) {
      await page.keyboard.press(key);
      await expect(page.getByTestId("project-menu-new")).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("project-menu")).toHaveCount(0);
      await expect(button(page)).toBeFocused();
    }
    await page.keyboard.press("Enter");
    const menu = page.getByTestId("project-menu");
    await expect(menu.getByRole("menuitem")).toHaveText([...text.items]);
    await expect(menu.locator(".project-menu-heading")).toHaveText(text.recent);
    await expect(page.getByTestId("project-menu-recent-item")).toHaveAttribute("title", "own");
    for (const at of [1, 2, 3, 0]) {
      await page.keyboard.press("ArrowDown");
      await expect(menu.getByRole("menuitem").nth(at)).toBeFocused();
    }
    await page.keyboard.press("ArrowUp");
    await expect(page.getByTestId("project-menu-start")).toBeFocused();
    // Nothing of it is cut by the window or lies under the stage.
    const box = (await menu.boundingBox())!;
    expect(await menu.evaluate((node, [x, y]) => node.contains(document.elementFromPoint(x, y)), [box.x + box.width - 8, box.y + box.height - 8])).toBe(true);
    await page.mouse.click(600, 400);
    await expect(menu).toHaveCount(0);
  });

  test(`unsaved edits are asked about with three answers (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    await editTitle(page);
    const ask = async () => {
      await choose(page, "project-menu-recent-item");
      await expect(dialog(page)).toBeVisible();
    };
    await ask();
    await expect(page.locator("#confirm-title")).toHaveText(text.title);
    await expect(page.locator("#confirm-message")).toHaveText(text.message);
    await expect(dialog(page).getByRole("button")).toHaveText([...text.buttons]);
    await expect(page.getByTestId("confirm-cancel")).toBeFocused();
    // Cancel and Esc: everything is as it was, the focus included.
    const stays = async () => {
      await expect(dialog(page)).toHaveCount(0);
      await expect(name(page)).toHaveText("Крыша");
      await expect(button(page)).toBeFocused();
      expect(await store(page, (state) => [state.dirty, state.canUndo, state.snapshot.project.scenes[state.sceneId].title])).toEqual([true, true, "Edited"]);
    };
    await page.getByTestId("confirm-cancel").click();
    await stays();
    await ask();
    await page.keyboard.press("Escape");
    await stays();

    // Save: the edit is there when the project is open again.
    await ask();
    await page.getByTestId("confirm-accept").click();
    await expect(name(page)).toHaveText("Own");
    expect(await store(page, (state) => [state.dirty, state.canUndo, state.recoveryPrompt])).toEqual([false, false, null]);
    await choose(page, "project-menu-recent-item");
    await expect(name(page)).toHaveText("Крыша");
    expect(await store(page, (state) => state.snapshot.project.scenes[state.sceneId].title)).toBe("Edited");
  });
}

test("Don't save drops the edits and their recovery copy", async ({ page }) => {
  await openDemo(page);
  await editTitle(page);
  await page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().flushRecovery());
  await choose(page, "project-menu-recent-item");
  await page.getByTestId("confirm-other").click();
  await expect(name(page)).toHaveText("Own");
  await expect(page.getByTestId("recovery-prompt")).toHaveCount(0);
  await choose(page, "project-menu-recent-item");
  await expect(name(page)).toHaveText("Крыша");
  await expect.poll(() => store(page, (state) => state.editingBlocked)).toBe(false);
  await expect(page.getByTestId("recovery-prompt")).toHaveCount(0);
  expect(await store(page, (state) => state.snapshot.project.scenes[state.sceneId].title)).not.toBe("Edited");
});

test("without unsaved edits nothing is asked, and nothing of the last project stays", async ({ page }) => {
  await openDemo(page);
  await page.locator(".v2-scene-switch select").selectOption({ index: 1 });
  await page.locator(".rail").getByRole("button", { name: "Map", exact: true }).click();
  await choose(page, "project-menu-recent-item");
  await expect(name(page)).toHaveText("Own");
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.locator(".rail").getByRole("button", { name: "Scenes", exact: true })).toHaveClass(/active/);
  await expect(page.getByTestId("history-undo")).toBeDisabled();
  expect(await store(page, (state) => state.sceneId === state.snapshot.project.meta.start_scene)).toBe(true);
  await expect(page.locator(".v2-scene-switch select option")).toHaveCount(await store(page, (state) => Object.keys(state.snapshot.project.scenes).length));
});

test("a failed save keeps the project open and says why", async ({ page }) => {
  await openDemo(page);
  await editTitle(page);
  await page.evaluate(() => { (window as unknown as Win).__VN_EDITOR_STORE__.getState().api.projectSave = async () => { throw new Error("disk full"); }; });
  await choose(page, "project-menu-start");
  await page.getByTestId("confirm-accept").click();
  await expect(page.getByText("disk full").first()).toBeVisible();
  await expect(name(page)).toHaveText("Крыша");
  expect(await store(page, (state) => [state.dirty, state.canUndo])).toEqual([true, true]);
});

test("Open… asks for the folder first, and only then about the edits", async ({ page }) => {
  await openDemo(page);
  await editTitle(page);
  const pick = (folder: string | null) => page.evaluate((folder) => {
    const win = window as unknown as Win & { picked: number };
    win.picked = 0;
    win.__VN_EDITOR_STORE__.getState().api.pickFolder = async () => { win.picked += 1; return folder; };
  }, folder);
  const picked = () => page.evaluate(() => (window as unknown as { picked: number }).picked);
  // No folder chosen, or the open project's own: nothing happens.
  for (const folder of [null, "demo"]) {
    await pick(folder);
    await choose(page, "project-menu-open");
    await expect.poll(picked).toBe(1);
    await expect(dialog(page)).toHaveCount(0);
    expect(await store(page, (state) => [state.path, state.dirty])).toEqual(["demo", true]);
  }
  await pick("own");
  await choose(page, "project-menu-open");
  await expect(dialog(page)).toBeVisible();
  await page.getByTestId("confirm-other").click();
  await expect(name(page)).toHaveText("Own");
});

test("New project… and Back to start screen lead to the start screen", async ({ page }) => {
  await openDemo(page);
  await choose(page, "project-menu-start");
  await expect(page.getByTestId("welcome-recents")).toBeVisible();
  await expect(page.getByTestId("welcome-title")).toHaveCount(0);
  await page.getByTestId("welcome-recents").getByRole("button", { name: /Крыша/ }).click();
  await expect(name(page)).toHaveText("Крыша");

  await choose(page, "project-menu-new");
  await expect(page.getByTestId("welcome-title")).toBeFocused();
  await page.keyboard.type("Second");
  await page.keyboard.press("Enter");
  await expect(name(page)).toHaveText("Second");
  await button(page).click();
  await expect(page.getByTestId("project-menu-recent-item")).toHaveText(["Крыша", "Own"]);
});

test("Help asks as well before it opens the tutorial or the example", async ({ page }) => {
  await openDemo(page);
  await editTitle(page);
  await page.getByTestId("help-button").click();
  await page.getByTestId("help-open-tutorial").click();
  await expect(dialog(page)).toBeVisible();
  await page.getByTestId("confirm-cancel").click();
  await expect(name(page)).toHaveText("Крыша");
  await page.getByTestId("help-button").click();
  await page.getByTestId("help-open-tutorial").click();
  await page.getByTestId("confirm-accept").click();
  await expect(page.getByTestId("tutorial-panel")).toBeVisible();
  await expect(name(page)).not.toHaveText("Крыша");
});

for (const [locale, width] of [["en", 1280], ["ru", 1280], ["ru", 683]] as const) {
  test(`the finished tutorial leads to a project of one's own (${locale}, ${width} px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 768 });
    await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
    await page.goto("/");
    await page.getByTestId("welcome-start-tutorial").click();
    await expect(page.getByTestId("tutorial-panel")).toBeVisible();
    const own = page.getByTestId("tutorial-own-project");
    await expect(own).toHaveCount(0);
    await page.evaluate(async () => {
      const state = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
      const ids = [...document.querySelectorAll("[data-testid^='tutorial-step-']")].map((step) => (step as HTMLElement).dataset.testid!.replace("tutorial-step-", ""));
      const all = ids.length ? ids : ["change_line", "add_choice", "swap_background", "change_box_colour", "move_quick_bar", "apply_style", "press_play", "export_web"];
      await state.syncTutorialProgress(all, { box_color: null, quick_bar: null });
    });
    await expect(own).toHaveText(TEXT[locale].own);
    await expect(own).toBeInViewport({ ratio: 1 });
    expect(await own.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    // The one bright button of the panel: no task asks for anything any more.
    const bright = () => own.evaluate((node) => [getComputedStyle(node).backgroundColor, getComputedStyle(node).color]);
    const main = await page.locator(".topbar button.primary").evaluate((node) => [getComputedStyle(node).backgroundColor, getComputedStyle(node).color]);
    expect(await bright()).toEqual(main);
    await expect(page.locator(".tutorial-show")).toHaveCount(0);
    if (width > 900) {
      await page.getByTestId("tutorial-collapse").click();
      await expect(page.getByTestId("tutorial-expand")).toBeVisible();
      await expect(own).toBeInViewport({ ratio: 1 });
      expect(await bright()).toEqual(main);
    }
    await editTitle(page);
    await own.click();
    await expect(dialog(page)).toBeVisible();
    await page.getByTestId("confirm-other").click();
    await page.getByTestId("welcome-title").fill("Mine");
    await page.keyboard.press("Enter");
    await expect(name(page)).toHaveText("Mine");
    await expect(page.getByTestId("tutorial-panel")).toHaveCount(0);
    await expect(page.getByTestId("tutorial-expand")).toHaveCount(0);
  });
}
