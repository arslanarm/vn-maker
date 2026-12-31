import { expect, test, type Locator, type Page } from "./test";

// The browser's menu has "Reload", which closed the project without a question
// (#j8aj5np9). The host puts the same script into the preview's frames.

async function openDemo(page: Page) {
  await page.addInitScript(() => localStorage.setItem("vn-editor-locale", "en"));
  await page.goto("/");
  await page.waitForFunction(() => "__VN_EDITOR_STORE__" in window);
  await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().openPath("demo"));
  await expect(page.getByTestId("project-title")).toHaveText("Крыша");
  await page.evaluate(() => {
    (window as any).menus = [];
    window.addEventListener("contextmenu", (event) => (window as any).menus.push(event.defaultPrevented));
  });
}
/** Whether the browser opened its own menu after a right click here. */
async function browserMenu(page: Page, at: Locator, position?: { x: number; y: number }) {
  await page.evaluate(() => { (window as any).menus = []; });
  await at.click({ button: "right", position });
  const menus = await page.evaluate(() => (window as any).menus as boolean[]);
  expect(menus).toHaveLength(1);
  return !menus[0];
}
async function middle(page: Page, of: Locator) {
  const [stage, box] = [(await page.getByTestId("v2-stage").boundingBox())!, (await of.boundingBox())!];
  return { x: box.x + box.width / 2 - stage.x, y: box.y + box.height / 2 - stage.y };
}
const tab = (page: Page, name: string) => page.locator(".rail").getByRole("button", { name, exact: true });

test("a right click opens no browser menu, except in a text field", async ({ page }) => {
  await openDemo(page);
  expect(await browserMenu(page, page.locator(".rail"), { x: 20, y: 400 })).toBe(false);
  expect(await browserMenu(page, page.locator(".topbar"), { x: 500, y: 10 })).toBe(false);
  const anna = page.locator('[data-stage-item="game.sprite.anna"]');
  await expect(anna).toBeAttached({ timeout: 30_000 });
  // The picture under it takes the click: the character's button is for the keyboard.
  expect(await browserMenu(page, page.getByTestId("v2-stage"), await middle(page, anna))).toBe(false);
  // Cut, Copy and Paste stay where one types.
  expect(await browserMenu(page, page.getByPlaceholder("Search the shelf"))).toBe(true);
  // A menu of the editor's own still opens.
  await page.getByRole("button", { name: "Show every step" }).click();
  await page.getByTestId("strip-step-0").click({ button: "right" });
  await expect(page.getByRole("menu").first()).toBeVisible();
  await page.keyboard.press("Escape");

  await tab(page, "Map").click();
  await expect(page.getByTestId("scene-node-hallway")).toBeVisible();
  expect(await browserMenu(page, page.getByTestId("scene-node-hallway"))).toBe(false);
  expect(await browserMenu(page, page.locator(".react-flow__pane"), { x: 5, y: 300 })).toBe(false);
});

test("the keys that reload a page leave the project open", async ({ page }) => {
  await openDemo(page);
  await page.evaluate(() => {
    (window as any).__VN_EDITOR_STORE__.getState().renameScene("rooftop", "Not saved");
    (window as any).kept = [];
    window.addEventListener("keydown", (event) => (window as any).kept.push(event.defaultPrevented));
  });
  for (const keys of ["F5", "Control+F5", "Control+r", "Control+Shift+R"]) {
    await page.keyboard.press(keys);
    expect(await page.evaluate(() => (window as any).kept.at(-1)), keys).toBe(true);
  }
  // With a Russian keyboard the same key gives another letter.
  expect(await page.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "к", code: "KeyR", ctrlKey: true, cancelable: true })))).toBe(false);
  // A plain letter is just a letter.
  expect(await page.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "r", code: "KeyR", cancelable: true })))).toBe(true);
  expect(await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().snapshot.project.scenes.rooftop.title)).toBe("Not saved");
});
