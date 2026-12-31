import { expect, test, type Page } from "./test";

// Something of the editor fails while it is drawn (#j8aj5np9): a screen says so
// instead of an empty window, and no edit is lost. The failure is made with the
// switch of src/broken/breakHere.ts, which only Playwright's build has.

const TEXT = {
  en: {
    area: "This part of the editor couldn't be shown", editor: "The editor couldn't be shown", why: "This is a fault in the editor, not in your project.",
    kept: "Your unsaved changes are safe.", notKept: "Your changes are only in this window for now. Save the project before you close the editor.",
    again: "It didn't work again.", retry: "Try again", save: "Save", scenes: "Open scenes", start: "Go to the start screen", close: "Close the editor",
    details: "Details", copy: "Copy", copied: "Copied", map: "Map", question: "Save changes to “Крыша”?", dontSave: "Don't save", cancel: "Cancel",
    warning: "The copy of your changes couldn't be written. If you close the editor, they will be lost. Press × again to close without saving.",
    restore: "Restore", openSaved: "Open the saved version",
  },
  ru: {
    area: "Не удалось показать этот раздел", editor: "Не удалось показать редактор", why: "Это ошибка редактора, а не вашего проекта.",
    kept: "Несохранённые правки на месте.", notKept: "Правки пока только в этом окне. Сохраните проект, прежде чем закрывать редактор.",
    again: "Снова не получилось.", retry: "Попробовать снова", save: "Сохранить", scenes: "Открыть сцены", start: "На начальный экран", close: "Закрыть редактор",
    details: "Подробности", copy: "Копировать", copied: "Скопировано", map: "Карта", question: "Сохранить изменения в «Крыша»?", dontSave: "Не сохранять", cancel: "Отмена",
    warning: "Копию правок записать не удалось. Если закрыть редактор, они пропадут. Нажмите крестик ещё раз, чтобы закрыть без сохранения.",
    restore: "Восстановить", openSaved: "Открыть сохранённую версию",
  },
} as const;
test.use({ expectsBroken: true });

type Win = { __VN_EDITOR_STORE__: { getState: () => any }; __VN_BREAK__?: string[] };
type Place = "map" | "scenes" | "editor" | "question";

const area = (page: Page) => page.getByTestId("broken-area");
const whole = (page: Page) => page.getByTestId("broken-editor");
const rail = (page: Page, name: string) => page.locator(".rail").getByRole("button", { name, exact: true });
const cross = (page: Page) => page.evaluate(() => { window.dispatchEvent(new Event("mock-window-close")); });
const closed = (page: Page) => expect(page.locator("html")).toHaveAttribute("data-mock-window", "closed");
const open = (page: Page) => expect(page.locator("html")).not.toHaveAttribute("data-mock-window", "closed");
const breakAt = (page: Page, ...places: Place[]) => page.evaluate((places) => {
  (window as unknown as Win).__VN_BREAK__ = places;
  window.dispatchEvent(new Event("vn-break"));
}, places);
const title = (page: Page) => page.evaluate(() => {
  const state = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
  return state.snapshot?.project.scenes.rooftop.title ?? null;
});
/** An edit and the failure in one task: the copy is not due for two more seconds. */
const editAndBreak = (page: Page, name: string, ...places: Place[]) => page.evaluate(([name, places]) => {
  const win = window as unknown as Win;
  win.__VN_EDITOR_STORE__.getState().renameScene("rooftop", name);
  win.__VN_BREAK__ = places as string[];
  window.dispatchEvent(new Event("vn-break"));
}, [name, places] as const);
const noCopies = (page: Page) => page.evaluate(() => {
  (window as unknown as Win).__VN_EDITOR_STORE__.getState().api.recoveryWrite = async () => { throw new Error("disk full"); };
});
async function openDemo(page: Page, locale: "en" | "ru" = "en") {
  await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
  await page.goto("/");
  await openAgain(page);
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().editingBlocked)).toBe(false);
}
async function openAgain(page: Page) {
  await page.waitForFunction(() => "__VN_EDITOR_STORE__" in window);
  await page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().openPath("demo"));
  await expect(page.getByTestId("project-title")).toHaveText("Крыша");
}

for (const locale of ["en", "ru"] as const) {
  const text = TEXT[locale];

  test(`a broken tab leaves the rest of the editor working (${locale})`, async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openDemo(page, locale);
    await rail(page, text.map).click();
    await expect(page.getByTestId("scene-node-hallway")).toBeVisible();
    await editAndBreak(page, "Just typed", "map");

    await expect(area(page).getByRole("heading")).toHaveText(text.area);
    await expect(area(page)).toContainText(text.why);
    await expect(area(page).getByTestId("broken-edits")).toHaveText(text.kept);
    await expect(whole(page)).toHaveCount(0);
    // Save stands in the top bar, so it is not repeated.
    await expect(area(page).getByRole("button")).toHaveText([text.retry]);
    await expect(area(page).getByRole("button", { name: text.retry })).toBeFocused();
    await area(page).getByText(text.details).click();
    await expect(area(page).getByTestId("broken-details-text")).toContainText("broken on purpose: map");
    await area(page).getByRole("button", { name: text.copy }).click();
    await expect(area(page).getByRole("button", { name: text.copied })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("broken on purpose: map");

    // Again at once: the way out is another tab.
    await area(page).getByRole("button", { name: text.retry }).click();
    await expect(area(page)).toContainText(text.again);
    await expect(area(page)).not.toContainText(text.why);
    await area(page).getByRole("button", { name: text.scenes }).click();
    await expect(area(page)).toHaveCount(0);
    await expect(page.getByTestId("v2-stage")).toBeVisible();
    expect(await title(page)).toBe("Just typed");

    // Repaired, the tab is there again.
    await breakAt(page);
    await rail(page, text.map).click();
    await expect(page.getByTestId("scene-node-rooftop")).toContainText("Just typed");
  });

  test(`the whole editor broken: the edits of the last moment are kept, and work goes on (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    await editAndBreak(page, "Just typed", "editor");
    await expect(whole(page).getByRole("heading")).toHaveText(text.editor);
    await expect(whole(page).getByTestId("broken-edits")).toHaveText(text.kept);
    await expect(whole(page).getByRole("button")).toHaveText([text.retry, text.save, text.close]);

    // The page is lost right now: the copy has the edit already.
    await page.reload();
    await openAgain(page);
    await page.getByTestId("recovery-prompt").getByRole("button", { name: text.restore, exact: true }).click();
    expect(await title(page)).toBe("Just typed");

    await editAndBreak(page, "And this", "editor");
    await breakAt(page);
    await whole(page).getByRole("button", { name: text.retry }).click();
    await expect(page.getByTestId("project-title")).toBeVisible();
    expect(await title(page)).toBe("And this");
  });

  test(`no copy could be written: the screen says so, and closing asks (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    await noCopies(page);
    await editAndBreak(page, "Only here", "editor");
    await expect(whole(page).getByTestId("broken-edits")).toHaveText(text.notKept);
    const question = page.getByRole("alertdialog", { name: text.question });
    await whole(page).getByRole("button", { name: text.close }).click();
    await question.getByRole("button", { name: text.cancel }).click();
    await cross(page);
    await question.getByRole("button", { name: text.cancel }).click();
    await open(page);
    await whole(page).getByRole("button", { name: text.save }).click();
    await expect(whole(page).getByTestId("broken-edits")).toHaveCount(0);
    await expect(whole(page).getByRole("button", { name: text.save })).toHaveCount(0);
    await cross(page);
    await closed(page);
  });

  test(`no copy and no question either: only the second press closes the window (${locale})`, async ({ page }) => {
    await page.clock.install();
    await openDemo(page, locale);
    await noCopies(page);
    await editAndBreak(page, "Only here", "question");
    // The editor itself works: the warning is a strip above it.
    const warning = page.getByTestId("close-warning");
    await expect(warning).toHaveCount(0);
    await cross(page);
    await expect(warning).toContainText(text.warning);
    await expect(warning.getByRole("button", { name: text.save })).toBeVisible();
    await open(page);
    // Ten seconds later a press is the first one again.
    await page.clock.runFor(10_500);
    await expect(warning).toHaveCount(0);
    await cross(page);
    await expect(warning).toBeVisible();
    await open(page);
    await cross(page);
    await closed(page);
  });
}

test("without a window of questions the copy is enough to close", async ({ page }) => {
  await openDemo(page);
  await editAndBreak(page, "In the copy", "question", "editor");
  await expect(whole(page)).toBeVisible();
  await cross(page);
  await closed(page);
  await page.reload();
  await openAgain(page);
  await page.getByTestId("recovery-restore").click();
  expect(await title(page)).toBe("In the copy");
});

test("the warning about closing stands on the screen of a broken editor", async ({ page }) => {
  await openDemo(page);
  await noCopies(page);
  await editAndBreak(page, "Only here", "question", "editor");
  await expect(whole(page).getByTestId("broken-edits")).toHaveText(TEXT.en.notKept);
  await cross(page);
  await expect(page.getByTestId("close-warning")).toHaveCount(1);
  await expect(whole(page).getByTestId("close-warning")).toHaveText(TEXT.en.warning);
  // Saved after all: nothing is left to warn about.
  await whole(page).getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("close-warning")).toHaveCount(0);
  await cross(page);
  await closed(page);
});

test("the project itself breaks its screen: the way out is the start screen and the saved version", async ({ page }) => {
  await openDemo(page);
  await editAndBreak(page, "Breaks the scenes", "scenes");
  await area(page).getByRole("button", { name: TEXT.en.retry }).click();
  await expect(area(page)).toContainText(TEXT.en.again);
  // Its edits are in the copy, so nothing is asked.
  await area(page).getByRole("button", { name: TEXT.en.start }).click();
  await expect(page.getByRole("button", { name: "Open demo project" })).toBeVisible();
  await breakAt(page);
  await openAgain(page);
  await page.getByTestId("recovery-prompt").getByRole("button", { name: TEXT.en.openSaved }).click();
  expect(await title(page)).toBe("Rooftop");
  await openDemoAnew(page);
  await expect(page.getByTestId("recovery-prompt")).toContainText("You set them aside");
});

async function openDemoAnew(page: Page) {
  await page.reload();
  await openAgain(page);
}
