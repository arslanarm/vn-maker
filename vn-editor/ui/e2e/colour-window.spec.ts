import { expect, test, type Locator, type Page } from "@playwright/test";

// The system's colour window writes every swatch at once, and its Cancel (or
// Esc) writes the first colour back. Cancelled, it leaves no trace (#g8qjncuz).

type Store = { getState(): any };
const see = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
    return { theme: JSON.stringify(s.snapshot.theme), project: JSON.stringify(s.snapshot.project), dirty: s.dirty, undo: s.canUndo, redo: s.canRedo };
  });
const boxColour = (page: Page) =>
  page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState().snapshot.theme?.dialogue?.box?.color ?? null);

async function openBox(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("vn-editor-locale", "en");
    // Chromium's own window would take the keyboard: the test plays the system's.
    window.addEventListener("click", (event) => { if ((event.target as Element).matches?.('input[type="color"]')) event.preventDefault(); }, true);
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.waitForFunction(() => Boolean((window as any).__VN_EDITOR_STORE__?.getState().sceneId));
  await page.getByTestId("moment-0").click();
  await expect(page.getByTestId("story-stage")).toHaveAttribute("data-stage-mode", "live", { timeout: 30_000 });
  await page.locator('[data-stage-item="game.dialogue.box"]').focus();
  return colourOf(page.locator(".v2-panel .stage-theme"));
}
const colourOf = (panel: Locator) => panel.locator('.v2-field-unit:has(> input[type="color"])').first();

/** Opens the colour window as a click on the swatch does. The window itself is
 * the system's: a page can't press its buttons. */
const openWindow = (swatch: Locator) => swatch.getByRole("button").first().click();
/** What the page gets for a swatch clicked in it, and for Cancel: the value,
 * then `input` and `change` (seen in WebKitGTK 2.52). */
const pick = (swatch: Locator, colour: string) =>
  swatch.locator('input[type="color"]').evaluate((node, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(node, value);
    node.dispatchEvent(new Event("input", { bubbles: true }));
    node.dispatchEvent(new Event("change", { bubbles: true }));
  }, colour);
/** The window is gone: the page has the focus again. */
const closed = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("focus")));
const value = (swatch: Locator) => swatch.locator('input[type="color"]').inputValue();

test("Cancel leaves the look, Undo, Redo, the note and the unsaved mark as they were", async ({ page }) => {
  const swatch = await openBox(page);
  const first = await value(swatch);
  const before = await see(page);
  expect(before).toMatchObject({ dirty: false, undo: false, redo: false });
  await openWindow(swatch);
  await pick(swatch, "#e01b24");
  await expect(page.getByTestId("stage-note")).toBeVisible();
  // Longer than the pause that parts two steps of typing.
  await page.waitForFunction((from) => performance.now() - from > 700, await page.evaluate(() => performance.now()));
  await pick(swatch, "#3584e4");
  await pick(swatch, first);
  await closed(page);
  expect(await see(page)).toEqual(before);
  await expect(page.getByTestId("stage-note")).toHaveCount(0);
  await page.keyboard.press("Control+z");
  expect(await see(page)).toEqual(before);
});

test("Cancel keeps an earlier step, what could be redone and the note there was", async ({ page }) => {
  const swatch = await openBox(page);
  for (const colour of ["#101010", "#202020"]) {
    await openWindow(swatch);
    await pick(swatch, colour);
    await closed(page);
  }
  await page.getByTestId("history-undo").click();
  await expect.poll(() => boxColour(page)).toBe("#101010");
  const before = await see(page);
  expect(before).toMatchObject({ undo: true, redo: true });
  await openWindow(swatch);
  await pick(swatch, "#e01b24");
  await pick(swatch, "#101010");
  await closed(page);
  expect(await see(page)).toEqual(before);
  await page.getByTestId("history-redo").click();
  await expect.poll(() => boxColour(page)).toBe("#202020");
  // With a note on the stage already: it is there after Cancel, too.
  await openWindow(swatch);
  await pick(swatch, "#303030");
  await closed(page);
  await expect(page.getByTestId("stage-note")).toBeVisible();
  await openWindow(swatch);
  await pick(swatch, "#e01b24");
  await pick(swatch, "#303030");
  await closed(page);
  await expect(page.getByTestId("stage-note")).toBeVisible();
  await page.getByTestId("stage-note").getByRole("button").click();
  await expect.poll(() => boxColour(page)).toBe("#202020");
});

test("what is chosen is one step, however many swatches were tried", async ({ page }) => {
  const swatch = await openBox(page);
  const before = await see(page);
  await openWindow(swatch);
  for (const colour of ["#e01b24", "#3584e4", "#33d17a"]) await pick(swatch, colour);
  await closed(page);
  expect(await boxColour(page)).toBe("#33d17a");
  await page.keyboard.press("Control+z");
  expect(await see(page)).toMatchObject({ theme: before.theme, dirty: false, undo: false, redo: true });
  await page.keyboard.press("Control+Shift+z");
  expect(await boxColour(page)).toBe("#33d17a");
});

test("the colour of letters: Cancel leaves the line as it was", async ({ page }) => {
  await openBox(page);
  await page.locator('[data-stage-item="game.dialogue.text"]').focus();
  const swatch = colourOf(page.getByTestId("stage-inspector")).or(page.getByTestId("stage-inspector").locator('span:has(> input[type="color"])')).first();
  const first = await value(swatch);
  const before = await see(page);
  await openWindow(swatch);
  await pick(swatch, "#e01b24");
  expect((await see(page)).project).toContain("color=#e01b24");
  await pick(swatch, first);
  await closed(page);
  expect(await see(page)).toEqual(before);
});
