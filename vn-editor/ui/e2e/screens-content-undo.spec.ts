import { expect, test, type Page } from "@playwright/test";

// #n4dmst45: typing in a Screens Content entry right after Undo of a delete,
// before the page draws the undone list, changes the entry the artist sees.
// Before, it changed whatever the store now held at the drawn index.

const trackTitles = (page: Page) =>
  page.evaluate(() =>
    ((window as any).__VN_EDITOR_STORE__.getState().snapshot.screens?.jukebox?.tracks ?? []).map((track: any) => track.title as string),
  );

test("typing right after Undo of a delete changes the drawn entry and keeps the Undo (en)", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.getByRole("button", { name: "Content", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Screens content" })).toBeVisible();

  const original = await trackTitles(page);
  expect(original.length).toBeGreaterThanOrEqual(2);
  const [first, second] = original;
  expect(first).not.toBe(second);

  // Delete the first track: the page now draws the second one at row 0.
  await page.locator('[data-screens-field="jukebox.tracks[0]"]').getByRole("button", { name: "Remove" }).click();
  await expect.poll(() => trackTitles(page)).toEqual(original.slice(1));
  const row0 = page.locator('[data-issue-field="jukebox.tracks[0].title"]');
  await expect(row0).toHaveValue(second);

  // Undo and a key in the drawn row 0 in one task, before the page draws the undone list.
  await page.evaluate((typed) => {
    (window as any).__VN_EDITOR_STORE__.getState().undo();
    const input = document.querySelector<HTMLInputElement>('[data-issue-field="jukebox.tracks[0].title"]')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setter.call(input, typed);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, `${second}!`);

  // The edit went to the track the artist saw; the undone track is back untouched.
  await expect.poll(() => trackTitles(page)).toEqual([first, `${second}!`, ...original.slice(2)]);
  await expect(page.locator('[data-issue-field="jukebox.tracks[1].title"]')).toHaveValue(`${second}!`);

  // One more Undo takes back only the typing.
  await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().undo());
  await expect.poll(() => trackTitles(page)).toEqual(original);
});
