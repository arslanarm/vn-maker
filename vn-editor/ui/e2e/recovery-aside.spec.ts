import { expect, test, type Page } from "./test";

// "Open the saved version" keeps the copy of the unsaved edits (#j8aj5np9): it
// is set aside, out of the way of new copies and of saving, and offered again.

const TEXT = {
  en: {
    title: "Restore unsaved changes?", aside: "Restore the changes you set aside?", restore: "Restore", over: "Restore and overwrite on next Save", openSaved: "Open the saved version",
    discard: "Discard unsaved changes", discardAside: "Discard the changes you set aside", stays: "The copy of your changes stays. The editor will offer it again next time.",
    you: "You set them aside when you opened the saved version.", earlier: "There are also earlier changes you set aside, from 31 December, 10:42.", time: /31 December, 1\d:\d\d/,
    newer: "“Open the saved version” keeps it.",
  },
  ru: {
    title: "Восстановить несохранённые изменения?", aside: "Восстановить отложенные изменения?", restore: "Восстановить", over: "Восстановить и перезаписать при следующем сохранении", openSaved: "Открыть сохранённую версию",
    discard: "Удалить несохранённые изменения", discardAside: "Удалить отложенные изменения", stays: "Копия правок останется, редактор предложит её при следующем открытии.",
    you: "Вы отложили их, когда открыли сохранённую версию.", earlier: "Есть и более ранние отложенные изменения от 31 декабря, 10:42.", time: /31 декабря, 1\d:\d\d/,
    newer: "«Открыть сохранённую версию» её не тронет.",
  },
} as const;
type Win = { __VN_EDITOR_STORE__: { getState: () => any } };

const prompt = (page: Page) => page.getByTestId("recovery-prompt");
const title = (page: Page) => page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().snapshot.project.scenes.rooftop.title);
const edit = (page: Page, name: string) => page.evaluate(async (name) => {
  const state = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
  state.renameScene("rooftop", name);
  await state.flushRecovery();
}, name);
const save = (page: Page) => page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().save());
async function open(page: Page) {
  await page.goto("/");
  await page.waitForFunction(() => "__VN_EDITOR_STORE__" in window);
  await page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().openPath("demo"));
  await expect(page.getByTestId("project-title")).toHaveText("Крыша");
}
/** The mock's saved project outlives a reload only once there is one of its own. */
const keepDisk = (page: Page) => page.evaluate(() => {
  (window as unknown as { __VN_EDITOR_MOCK__: { simulateDiskEdit: (title: string) => void } }).__VN_EDITOR_MOCK__.simulateDiskEdit("Крыша");
});
const quiet = async (page: Page) => {
  await open(page);
  await expect(prompt(page)).toHaveCount(0);
};

for (const locale of ["en", "ru"] as const) {
  const text = TEXT[locale];
  test(`the copy outlives new edits and saves; two copies are offered one after the other (${locale})`, async ({ page }) => {
    await page.clock.install({ time: new Date(2026, 11, 31, 10, 42) });
    await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
    await open(page);
    await keepDisk(page);
    await edit(page, "First");
    await open(page);
    await expect(prompt(page).getByRole("heading")).toHaveText(text.title);
    await expect(prompt(page).getByRole("button")).toHaveText([text.restore, text.openSaved, text.discard]);
    await expect(prompt(page)).toContainText(text.stays);
    await expect(page.getByTestId("recovery-earlier")).toHaveCount(0);
    await prompt(page).getByRole("button", { name: text.openSaved }).click();
    await expect(prompt(page)).toHaveCount(0);
    expect(await title(page)).toBe("Rooftop");

    // New work, saved: the copy set aside is still there, whole.
    await edit(page, "New work");
    expect(await save(page)).toBe(true);
    await open(page);
    await expect(prompt(page).getByRole("heading")).toHaveText(text.aside);
    await expect(prompt(page)).toContainText(text.you);
    await expect(prompt(page)).toContainText(text.time);
    // Saved since: the newer version is warned about here too.
    await expect(page.getByTestId("recovery-disk-changed")).toContainText(text.newer);
    await expect(prompt(page).getByRole("button")).toHaveText([text.over, text.openSaved, text.discardAside]);
    await prompt(page).getByRole("button", { name: text.openSaved }).click();

    // A fresh copy comes first and names the earlier one.
    await page.clock.fastForward(60_000);
    await edit(page, "Second");
    await open(page);
    await expect(prompt(page).getByRole("heading")).toHaveText(text.title);
    await expect(page.getByTestId("recovery-earlier")).toContainText(text.earlier);
    await prompt(page).getByRole("button", { name: text.discard }).click();
    await expect(prompt(page).getByRole("heading")).toHaveText(text.aside);
    await prompt(page).getByRole("button", { name: new RegExp(`^${text.restore}`) }).click();
    expect(await title(page)).toBe("First");
    // Restored but not saved, it stays; saved, it is gone.
    const asides = () => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("vn-editor-recovery:aside:")).length);
    expect(await asides()).toBe(1);
    expect(await save(page)).toBe(true);
    await expect.poll(asides).toBe(0);
    await quiet(page);
  });
}

test("the copy that could not be set aside keeps the question open", async ({ page }) => {
  await open(page);
  await edit(page, "First");
  await open(page);
  await page.evaluate(() => {
    (window as unknown as Win).__VN_EDITOR_STORE__.getState().api.recoverySetAside = async () => { throw new Error("disk full"); };
  });
  await prompt(page).getByRole("button", { name: TEXT.en.openSaved }).click();
  await expect(prompt(page).getByRole("alert")).toBeVisible();
  await prompt(page).getByRole("button", { name: TEXT.en.restore, exact: true }).click();
  expect(await title(page)).toBe("First");
});

test("two copies set aside and a fresh one: none goes without a word", async ({ page }) => {
  await page.clock.install({ time: new Date(2026, 11, 31, 10, 42) });
  const button = (name: string) => prompt(page).getByRole("button", { name, exact: true });
  await open(page);
  await keepDisk(page);
  for (const name of ["Oldest", "Older", "Fresh"]) {
    await edit(page, name);
    await page.clock.fastForward(60_000);
    await open(page);
    if (name !== "Fresh") await button(TEXT.en.openSaved).click();
  }
  // Restored: only the fresh copy goes with Save.
  await button(TEXT.en.restore).click();
  expect(await title(page)).toBe("Fresh");
  expect(await save(page)).toBe(true);
  for (const time of ["10:43", "10:42"]) {
    await open(page);
    await expect(prompt(page)).toContainText(`Changes from 31 December, ${time}`);
    await expect(page.getByTestId("recovery-earlier")).toHaveCount(time === "10:43" ? 1 : 0);
    if (time === "10:43") await button(TEXT.en.discardAside).click();
    else await button(TEXT.en.openSaved).click();
  }
  await open(page);
  await button(TEXT.en.over).click();
  expect(await title(page)).toBe("Oldest");
});
