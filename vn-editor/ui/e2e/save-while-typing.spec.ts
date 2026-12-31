import { expect, test, type Locator, type Page } from "@playwright/test";
import { lineField, selectStepByText } from "./v2";

// Ctrl+S saves from any field, with what was just typed in it, and the typing
// goes on where it was (#g8qjncuz).

type State = { dirty: boolean; saveCount: number; sceneId: string; snapshot: any };
const state = <T,>(page: Page, read: string) =>
  page.evaluate((code) => {
    const now = (window as unknown as { __VN_EDITOR_STORE__: { getState(): State } }).__VN_EDITOR_STORE__.getState();
    return new Function("s", `return ${code}`)(now);
  }, read) as Promise<T>;

async function openDemo(page: Page, locale = "en") {
  await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
  await page.goto("/");
  await page.getByRole("button", { name: locale === "ru" ? "Открыть демо-проект" : "Open demo project" }).click();
  await page.waitForFunction(() => Boolean((window as any).__VN_EDITOR_STORE__?.getState().sceneId));
  await page.getByTestId("moment-0").click();
}

/** One press saves everything: one more save, nothing left unsaved. */
async function saves(page: Page, press: () => Promise<unknown>) {
  await expect.poll(() => state(page, "s.dirty")).toBe(true);
  await savesTyped(page, press);
}
async function savesTyped(page: Page, press: () => Promise<unknown>) {
  const before = await state<number>(page, "s.saveCount");
  await press();
  await expect.poll(() => state(page, "s.saveCount")).toBe(before + 1);
  await expect.poll(() => state(page, "s.dirty")).toBe(false);
}
const ctrlS = (page: Page) => () => page.keyboard.press("Control+s");
/** The S key of a Russian keyboard, as the browser reports it. */
const russianS = (field: Locator, mods: { ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean }) => () =>
  field.evaluate((node, keys) => node.dispatchEvent(new KeyboardEvent("keydown", { key: "ы", code: "KeyS", bubbles: true, cancelable: true, ...keys })), mods);

const lineText = (page: Page) => state<string>(page, "s.snapshot.project.scenes[s.sceneId].steps.find((step) => step.type === 'line').text");

test("a line typed on the stage", async ({ page }) => {
  await openDemo(page);
  await lineField(page);
  const field = page.locator(".stage-text-field");
  await expect(field).toBeFocused();
  await page.keyboard.press("Home");
  await page.keyboard.type("One ");
  await saves(page, ctrlS(page));
  await expect(field).toBeFocused();
  // The caret stayed after "One ".
  await page.keyboard.type("two ");
  await expect.poll(() => lineText(page)).toMatch(/^One two /);
  await saves(page, russianS(field, { ctrlKey: true }));
  await page.keyboard.type("three ");
  await expect.poll(() => lineText(page)).toMatch(/^One two three /);
  await saves(page, russianS(field, { metaKey: true }));
  // AltGr+S types a letter: it is not a save.
  await page.keyboard.type("four ");
  const count = await state(page, "s.saveCount");
  await russianS(field, { ctrlKey: true, altKey: true })();
  expect(await state(page, "s.saveCount")).toBe(count);
  expect(await state(page, "s.dirty")).toBe(true);
});

test("a selection in the line survives the save", async ({ page }) => {
  await openDemo(page);
  await lineField(page);
  await page.keyboard.press("Home");
  await page.keyboard.type("Word ");
  for (let i = 0; i < 5; i += 1) await page.keyboard.press("Shift+ArrowLeft");
  await saves(page, ctrlS(page));
  expect(await page.evaluate(() => String(getSelection()))).toBe("Word ");
});

test("the line's text box in the panel", async ({ page }) => {
  await openDemo(page);
  await lineField(page);
  await page.getByRole("button", { name: "Edit as text" }).click();
  const box = page.getByTestId("stage-line-text");
  await expect(box).toBeFocused();
  await page.keyboard.press("Control+Home");
  await page.keyboard.type("Panel ");
  await saves(page, ctrlS(page));
  await expect(box).toBeFocused();
  await page.keyboard.type("words ");
  await expect.poll(() => lineText(page)).toMatch(/^Panel words /);
});

test("a number that is still being typed", async ({ page }) => {
  await openDemo(page);
  await expect(page.locator('[data-stage-item="game.sprite.anna"]')).toBeAttached({ timeout: 30_000 });
  await page.locator('[data-stage-item="game.sprite.anna"]').focus();
  const place = page.getByTestId("stage-inspector").getByLabel("Place X");
  await place.fill("37");
  // Not written yet: the field writes when it is left.
  expect(await state(page, "s.dirty")).toBe(false);
  await savesTyped(page, ctrlS(page));
  await expect(place).toBeFocused();
  await expect(place).toHaveValue("37");
  expect(JSON.stringify(await state(page, "s.snapshot.project.scenes[s.sceneId].steps"))).toContain('"x":0.37');
});

test("an answer typed on its button", async ({ page }) => {
  await openDemo(page);
  await page.locator(".scene-list").getByRole("button", { name: /Talking with Anna/ }).click();
  await selectStepByText(page, /answer/i);
  const answer = page.locator('[data-stage-item="game.choice.0"]');
  await expect(answer).toBeAttached({ timeout: 30_000 });
  await answer.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".stage-text-field")).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.type(" now");
  await saves(page, ctrlS(page));
  await page.keyboard.type("!");
  await expect.poll(() => state(page, "JSON.stringify(s.snapshot.project.scenes[s.sceneId])")).toContain(" now!");
});

test("names that are written when their field is left", async ({ page }) => {
  await openDemo(page);
  await page.getByRole("button", { name: "Project", exact: true }).click();
  const id = page.locator('[data-project-field="game_id"]');
  await id.fill("my_first_game");
  await savesTyped(page, ctrlS(page));
  await expect(id).toBeFocused();
  expect(await state(page, "s.snapshot.project.meta.game_id")).toBe("my_first_game");
  // Renaming a variable builds its row again: the field goes on.
  await page.locator(".variable-row input").nth(1).fill("renamed_one");
  await savesTyped(page, ctrlS(page));
  expect(await state(page, "s.snapshot.project.meta.variables[0].id")).toBe("renamed_one");
  await expect(page.locator(".variable-row input").nth(1)).toBeFocused();
  await page.keyboard.type("x");
  await expect(page.locator(".variable-row input").nth(1)).toHaveValue("renamed_onex");
});

test("F6 leaves a line that is typed in", async ({ page }) => {
  await openDemo(page);
  await lineField(page);
  await page.keyboard.press("F6");
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest(".v2-strip")))).toBe(true);
});

test("a question over the editor keeps Ctrl+S away", async ({ page }) => {
  await openDemo(page);
  await lineField(page);
  await page.keyboard.type("X");
  const count = await state(page, "s.saveCount");
  await page.evaluate(() => { void (window as any).__VN_EDITOR_STORE__.getState().leaveToStart(); });
  await expect(page.getByTestId("confirm-dialog").or(page.getByRole("alertdialog")).first()).toBeVisible();
  await page.keyboard.press("Control+s");
  await page.keyboard.press("Escape");
  expect(await state(page, "s.saveCount")).toBe(count);
  expect(await state(page, "s.dirty")).toBe(true);
});

for (const question of ["recovery", "other"] as const) {
  test(`Ctrl+S under a question writes no typed number (${question})`, async ({ page }) => {
    await openDemo(page);
    await expect(page.locator('[data-stage-item="game.sprite.anna"]')).toBeAttached({ timeout: 30_000 });
    await page.locator('[data-stage-item="game.sprite.anna"]').focus();
    const place = page.getByTestId("stage-inspector").getByLabel("Place X");
    await place.fill("37");
    const before = await state<string>(page, "JSON.stringify(s.snapshot.project)");
    const count = await state(page, "s.saveCount");
    const ask = (open: boolean) => page.evaluate(([kind, on]) => {
      const store = (window as any).__VN_EDITOR_STORE__;
      if (kind === "other") store.getState().setEditingBlocked(on);
      else store.setState({ recoveryPrompt: on ? { savedAtMs: 1, projectTitle: "Demo", snapshot: null, diskChanged: false, otherInstanceAlive: false, otherInstanceId: null, otherPid: null } : null });
    }, [question, open] as const);
    // The question opens with the number still in its field.
    await ask(true);
    await page.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "s", code: "KeyS", ctrlKey: true, bubbles: true, cancelable: true })));
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    expect(await state(page, "JSON.stringify(s.snapshot.project)")).toBe(before);
    expect(await state(page, "s.saveCount")).toBe(count);
    expect(await state(page, "s.dirty")).toBe(false);
    // The recovery window takes the focus, so the field is left anyway.
    if (question === "recovery") return;
    // Answered: the number is still there, and the next Ctrl+S takes it.
    await ask(false);
    await expect(place).toHaveValue("37");
    await savesTyped(page, ctrlS(page));
    expect(JSON.stringify(await state(page, "s.snapshot.project.scenes[s.sceneId].steps"))).toContain('"x":0.37');
  });
}
