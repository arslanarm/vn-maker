import { expect, test, type Page } from "@playwright/test";

// Closing the editor's window with unsaved edits (#y6enwmh6). An event stands
// for the cross; the host's side is src-tauri/src/window_close.rs.

const TEXT = {
  en: { title: "Save changes to “Крыша”?", message: "If you don't save, your changes will be lost.", buttons: ["Save", "Don't save", "Cancel"] },
  ru: { title: "Сохранить изменения в «Крыша»?", message: "Если не сохранить, правки будут потеряны.", buttons: ["Сохранить", "Не сохранять", "Отмена"] },
} as const;
type Win = { __VN_EDITOR_STORE__: { getState: () => any }; saves: number; finishSave: () => void };

const store = <T>(page: Page, read: (state: any) => T) =>
  page.evaluate(`(${read.toString()})(window.__VN_EDITOR_STORE__.getState())`) as Promise<T>;
const dialog = (page: Page) => page.getByTestId("confirm-dialog");
const cross = (page: Page) => page.evaluate(() => { window.dispatchEvent(new Event("mock-window-close")); });
const closed = (page: Page) => expect(page.locator("html")).toHaveAttribute("data-mock-window", "closed");
/** The answer has been dealt with, and the window is still there. */
const stays = async (page: Page) => {
  await expect(dialog(page)).toHaveCount(0);
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));
  await expect(page.locator("html")).not.toHaveAttribute("data-mock-window", "closed");
};
const title = (page: Page) => store(page, (state) => state.snapshot.project.scenes[state.sceneId].title);

async function openDemo(page: Page, locale: "en" | "ru" = "en") {
  await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
  await page.goto("/");
  await page.waitForFunction(() => "__VN_EDITOR_STORE__" in window);
  await page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().openPath("demo"));
  await expect(page.getByTestId("project-title")).toHaveText("Крыша");
  await expect.poll(() => store(page, (state) => state.editingBlocked)).toBe(false);
}
const edit = (page: Page) => page.evaluate(() => {
  const state = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
  state.renameScene(state.sceneId, "Edited");
  return (window as unknown as Win).__VN_EDITOR_STORE__.getState().flushRecovery();
});
const copy = (page: Page) => store(page, (state) => state.api.recoveryRead().then((read: any) => read !== null));
/** Saves wait until `finishSave`, and are counted. */
const slowSave = (page: Page) => page.evaluate(() => {
  const win = window as unknown as Win;
  const { api } = win.__VN_EDITOR_STORE__.getState();
  const save = api.projectSave.bind(api);
  win.saves = 0;
  api.projectSave = async (request: unknown) => {
    win.saves += 1;
    await new Promise<void>((resolve) => { win.finishSave = resolve; });
    return save(request);
  };
});

test("without unsaved edits the window closes at once", async ({ page }) => {
  await openDemo(page);
  await cross(page);
  await closed(page);
  await expect(dialog(page)).toHaveCount(0);
});

test("the start screen closes at once", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("welcome-new-empty")).toBeVisible();
  await cross(page);
  await closed(page);
});

for (const locale of ["en", "ru"] as const) {
  test(`Cancel and Esc leave everything as it was (${locale})`, async ({ page }) => {
    const text = TEXT[locale];
    await openDemo(page, locale);
    await edit(page);
    await page.getByTestId("project-menu-button").focus();
    for (const leave of [() => page.getByTestId("confirm-cancel").click(), () => page.keyboard.press("Escape")]) {
      await cross(page);
      await expect(page.locator("#confirm-title")).toHaveText(text.title);
      await expect(page.locator("#confirm-message")).toHaveText(text.message);
      await expect(dialog(page).getByRole("button")).toHaveText([...text.buttons]);
      await expect(page.getByTestId("confirm-cancel")).toBeFocused();
      await leave();
      await stays(page);
      await expect(page.getByTestId("project-menu-button")).toBeFocused();
      expect(await store(page, (state) => [state.dirty, state.canUndo])).toEqual([true, true]);
      expect(await title(page)).toBe("Edited");
      expect(await copy(page)).toBe(true);
    }
  });
}

test("Save saves and closes", async ({ page }) => {
  await openDemo(page);
  await edit(page);
  await cross(page);
  await page.getByTestId("confirm-accept").click();
  await closed(page);
  expect(await store(page, (state) => state.dirty)).toBe(false);
  expect(await copy(page)).toBe(false);
});

test("a failed save keeps the window open and says why", async ({ page }) => {
  await openDemo(page);
  await edit(page);
  await page.evaluate(() => { (window as unknown as Win).__VN_EDITOR_STORE__.getState().api.projectSave = async () => { throw new Error("disk full"); }; });
  await cross(page);
  await page.getByTestId("confirm-accept").click();
  await expect(page.getByText("disk full").first()).toBeVisible();
  await stays(page);
  expect(await store(page, (state) => state.dirty)).toBe(true);
  expect(await copy(page)).toBe(true);
  // And it can be asked again.
  await cross(page);
  await expect(dialog(page)).toBeVisible();
});

test("Don't save closes and removes the recovery copy for good", async ({ page }) => {
  await openDemo(page);
  await edit(page);
  await cross(page);
  await page.getByTestId("confirm-other").click();
  await closed(page);
  expect(await copy(page)).toBe(false);
  // The window loses the focus as it closes, which usually writes the copy.
  await store(page, (state) => state.flushRecovery());
  expect(await copy(page)).toBe(false);
});

test("closing again while the question is open asks nothing new", async ({ page }) => {
  await openDemo(page);
  await edit(page);
  await cross(page);
  await expect(dialog(page)).toBeVisible();
  await cross(page);
  await cross(page);
  await expect(dialog(page)).toHaveCount(1);
  await page.getByTestId("confirm-cancel").click();
  await stays(page);
  expect(await title(page)).toBe("Edited");
});

test("closing again during the save waits for that save", async ({ page }) => {
  await openDemo(page);
  await edit(page);
  await slowSave(page);
  await cross(page);
  await page.getByTestId("confirm-accept").click();
  await expect.poll(() => store(page, (state) => state.saving)).toBe(true);
  await cross(page);
  await stays(page);
  await page.evaluate(() => (window as unknown as Win).finishSave());
  await closed(page);
  expect(await page.evaluate(() => (window as unknown as Win).saves)).toBe(1);
});

test("closing during an ordinary save: edits made meanwhile are asked about", async ({ page }) => {
  await openDemo(page);
  await edit(page);
  await slowSave(page);
  await page.evaluate(() => {
    const { getState } = (window as unknown as Win).__VN_EDITOR_STORE__;
    void getState().save();
    getState().renameScene(getState().sceneId, "Later");
  });
  await cross(page);
  await stays(page);
  await page.evaluate(() => (window as unknown as Win).finishSave());
  await expect(dialog(page)).toBeVisible();
  await page.getByTestId("confirm-cancel").click();
  await stays(page);
  expect(await title(page)).toBe("Later");
});

test("text still being typed counts as an edit", async ({ page }) => {
  await openDemo(page);
  await page.locator(".rail").getByRole("button", { name: "Project", exact: true }).click();
  // This field hands its text over only when it is left.
  const field = page.locator('[data-project-field="game_id"]');
  await field.fill("typed_id");
  expect(await store(page, (state) => state.dirty)).toBe(false);
  await cross(page);
  await expect(dialog(page)).toBeVisible();
  await page.getByTestId("confirm-cancel").click();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("typed_id");
  expect(await store(page, (state) => state.snapshot.project.meta.game_id)).toBe("typed_id");
});

test("a field that was only entered is not an edit", async ({ page }) => {
  await openDemo(page);
  await page.locator(".rail").getByRole("button", { name: "Project", exact: true }).click();
  await page.locator('[data-project-field="game_id"]').click();
  await cross(page);
  await closed(page);
});

test("the question about restoring does not hold the window, and the copy stays", async ({ page }) => {
  await openDemo(page);
  await edit(page);
  await page.reload();
  await page.waitForFunction(() => "__VN_EDITOR_STORE__" in window);
  await page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().openPath("demo"));
  await expect(page.getByTestId("recovery-prompt")).toBeVisible();
  await cross(page);
  await closed(page);
  expect(await copy(page)).toBe(true);
});
