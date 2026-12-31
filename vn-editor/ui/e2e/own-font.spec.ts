// "Add your own font…" in the font menu: the font and its licence in one
// window and one Undo step (#7rpcdwri).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "./test";

const FONT = readFileSync(fileURLToPath(new URL("../../../examples/demo/assets/fonts/LiberationSerif-Regular.ttf", import.meta.url)));
const font = (name = "My Font.ttf", buffer = FONT) => ({ name, mimeType: "font/ttf", buffer });
const licence = { name: "OFL.txt", mimeType: "text/plain", buffer: Buffer.from("SIL OFL 1.1") };
const MINE = { path: "assets/fonts/My Font.ttf", license: "assets/fonts/My Font_LICENSE.txt" };

type Store = { snapshot: { theme: { fonts?: Record<string, unknown> } | null; assets: { path: string }[] } };
const store = <T,>(page: Page, read: (state: Store) => T) =>
  page.evaluate((source) => (0, eval)(`(${source})`)((window as any).__VN_EDITOR_STORE__.getState()), read.toString()) as Promise<T>;
const fonts = (page: Page) => store(page, (state) => state.snapshot.theme?.fonts ?? null);
const files = (page: Page) => store(page, (state) => state.snapshot.assets.map((asset) => asset.path));

async function openDemo(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.getByTestId("strip-card-game").click();
}

/** The font menu of the lines' box or of the speaker's name. */
async function openMenu(page: Page, owner: string, setting: string) {
  await page.evaluate((id) => (window as any).__VN_EDITOR_STORE__.getState().setVisualSelectedId(id), owner);
  await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", owner);
  await page.getByTestId(`inspector-setting-${setting}`).getByTestId("font-picker-button").click();
  return page.getByTestId("font-picker");
}
const linesMenu = (page: Page) => openMenu(page, "game.dialogue.box", "dialogue.text.font");
const namesMenu = (page: Page) => openMenu(page, "game.dialogue.name", "dialogue.name.text.font");

test("a font goes in with its licence, in one Undo step, and the next role is not asked again", async ({ page }) => {
  await openDemo(page);
  const before = await fonts(page);
  const menu = await linesMenu(page);
  await expect(menu.getByTestId("font-menu-for")).toHaveText("For lines and text without a font of its own");
  await expect(menu.locator('[data-font-option="built-in"]')).toHaveAttribute("aria-pressed", "true");
  await menu.getByTestId("font-menu-add").click();

  const window = page.getByRole("dialog", { name: "Add your own font" });
  const add = window.getByTestId("add-font-accept");
  await expect(window.getByTestId("add-font-cancel")).toBeFocused();
  await expect(add).toBeDisabled();
  await expect(window.getByTestId("add-font-missing")).toContainText("Choose a font file");
  await page.getByTestId("add-font-input").setInputFiles(font());
  await expect(window.getByTestId("add-font-file")).toHaveText("My Font.ttf");
  await expect(add).toBeDisabled();
  await expect(window.getByTestId("add-font-missing")).toHaveText("A licence is needed: the font goes into the game, so its licence goes with it.");
  await page.getByTestId("add-font-licence-input").setInputFiles(licence);
  await expect(window.getByTestId("add-font-licence")).toHaveText("OFL.txt");
  await expect(window.getByTestId("add-font-missing")).toHaveCount(0);

  // The theme never names a font whose files or licence are not there yet.
  await page.evaluate(() => {
    const editor = (window as any).__VN_EDITOR_STORE__;
    (window as any).__FONT_STATES__ = [];
    editor.subscribe((state: any) => {
      const line = state.snapshot?.theme?.fonts?.dialogue;
      const has = (path: string) => state.snapshot.assets.some((asset: any) => asset.path === path);
      if (line) (window as any).__FONT_STATES__.push(has(line.path) && has(line.license));
    });
  });
  await add.click();
  await expect(window).toHaveCount(0);
  await expect.poll(() => fonts(page)).toEqual({ ...before, dialogue: MINE });
  const states = await page.evaluate(() => (window as any).__FONT_STATES__ as boolean[]);
  expect(states.length).toBeGreaterThan(0);
  expect(states).not.toContain(false);

  await page.keyboard.press("Control+z");
  await expect.poll(() => fonts(page)).toEqual(before);
  await page.keyboard.press("Control+Shift+z");
  await expect.poll(() => fonts(page)).toEqual({ ...before, dialogue: MINE });

  // The font in use is in sight, not under the button at the end of the menu.
  await page.setViewportSize({ width: 1280, height: 480 });
  const lines = await linesMenu(page);
  const used = lines.locator(`[data-font-option="${MINE.path}"]`);
  await expect(used).toHaveAttribute("aria-pressed", "true");
  const [entry, end] = [await used.boundingBox(), await lines.getByTestId("font-menu-add").boundingBox()];
  expect(entry!.y + entry!.height).toBeLessThanOrEqual(end!.y);
  expect(end!.y + end!.height).toBeLessThanOrEqual(480);
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1280, height: 720 });

  const names = await namesMenu(page);
  await expect(names.getByTestId("font-menu-for")).toHaveText("For all names");
  await expect(names.locator('[data-font-option="built-in"]')).toContainText("Same as lines");
  const mine = names.locator(`[data-font-option="${MINE.path}"]`);
  await expect(mine).toContainText("My Font");
  await expect(mine.locator(".v2-font-check")).toHaveText("All letters available");
  await mine.click();
  await expect(page.getByTestId("add-font")).toHaveCount(0);
  await expect.poll(() => fonts(page)).toEqual({ ...before, dialogue: MINE, name: MINE });

  // Back to the lines' font.
  await (await namesMenu(page)).locator('[data-font-option="built-in"]').click();
  await expect.poll(() => fonts(page)).toEqual({ ...before, dialogue: MINE, name: null });
});

test("a licence picked along with the font is found, and the Library names it", async ({ page }) => {
  await openDemo(page);
  const before = await fonts(page);
  await (await linesMenu(page)).getByTestId("font-menu-add").click();
  await page.getByTestId("add-font-input").setInputFiles([licence, font()]);
  await expect(page.getByTestId("add-font-licence")).toHaveText("OFL.txt found next to the font");
  await page.getByTestId("add-font-accept").click();
  await expect.poll(async () => (await fonts(page))?.dialogue).toEqual(MINE);
  // Even when no role uses the font any more, its licence stays known.
  await page.keyboard.press("Control+z");
  await expect.poll(() => fonts(page)).toEqual(before);
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.getByRole("button", { name: "Fonts", exact: true }).click();
  const card = page.locator(".asset-card", { hasText: "My Font" });
  await expect(card.getByTestId("asset-credit-badge")).toHaveText("Has licence");
  await card.locator(".asset-card-pick").click();
  await expect(page.getByTestId("asset-credit-file")).toHaveText("The licence was added with the font: My Font_LICENSE.txt.");
});

test("files that can't be used are named in plain words and the project stays as it was", async ({ page }) => {
  await openDemo(page);
  const [before, had] = [await fonts(page), await files(page)];
  await (await linesMenu(page)).getByTestId("font-menu-add").click();
  const input = page.getByTestId("add-font-input");
  const error = page.getByTestId("add-font-font-error");
  await input.setInputFiles(font("photo.png"));
  await expect(error).toHaveText("“photo.png” isn’t a font. Choose a .ttf or .otf file.");
  await input.setInputFiles(font("torn.ttf", FONT.subarray(0, 200)));
  await expect(error).toContainText("the font is damaged");
  await page.evaluate(() => {
    const { api } = (window as any).__VN_EDITOR_STORE__.getState();
    const check = api.fontCheck;
    api.fontCheck = async () => {
      api.fontCheck = check;
      throw { code: "asset.import.font_too_big", message: "", params: { name: "huge.ttf", size: "64" }, target: { kind: "none", reason: "global" } };
    };
  });
  await input.setInputFiles(font("huge.ttf"));
  await expect(error).toContainText("a font can be up to 64 MB");
  await expect(page.getByTestId("add-font-file")).toHaveText("—");

  await input.setInputFiles(font());
  await expect(error).toHaveCount(0);
  await page.getByTestId("add-font-licence-input").setInputFiles({ ...licence, buffer: Buffer.from([0xff, 0, 1]) });
  await page.getByTestId("add-font-accept").click();
  await expect(page.getByTestId("add-font-licence-error")).toContainText("“OFL.txt” isn’t a licence text");
  // Keys stay in the window; Esc leaves it.
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("add-font")).toHaveCount(0);
  expect(await fonts(page)).toEqual(before);
  expect(await files(page)).toEqual(had);
});

test("a project's font without a known licence is asked for the licence only", async ({ page }) => {
  await openDemo(page);
  // The demo's font leaves the theme, and with it the only word of its licence.
  await page.evaluate(() => {
    const editor = (window as any).__VN_EDITOR_STORE__.getState();
    editor.updateTheme({ ...editor.snapshot.theme, fonts: {} });
  });
  const path = "assets/fonts/LiberationSerif-Regular.ttf";
  await (await linesMenu(page)).locator(`[data-font-option="${path}"]`).click();
  const window = page.getByRole("dialog", { name: "Add the font's licence" });
  await expect(window.getByTestId("add-font-file")).toHaveText("LiberationSerif-Regular.ttf");
  await expect(window.getByTestId("add-font-pick")).toHaveCount(0);
  await page.getByTestId("add-font-licence-input").setInputFiles(licence);
  await window.getByTestId("add-font-accept").click();
  await expect.poll(async () => (await fonts(page))?.dialogue).toEqual({ path, license: "assets/fonts/LiberationSerif-Regular_LICENSE.txt" });
});

test("the window speaks Russian", async ({ page }) => {
  await openDemo(page);
  await page.getByTestId("language-switch").selectOption("ru");
  const menu = await linesMenu(page);
  await expect(menu.getByTestId("font-menu-for")).toHaveText("Для реплик и текста без своего шрифта");
  await menu.getByRole("button", { name: "Добавить свой шрифт…" }).click();
  const window = page.getByRole("dialog", { name: "Добавить свой шрифт" });
  await page.getByTestId("add-font-input").setInputFiles(font());
  await expect(window.getByTestId("add-font-missing")).toHaveText("Нужна лицензия: шрифт войдёт в игру, а вместе с ним и его лицензия.");
});

test("closing the editor over the window asks about unsaved edits on top of it", async ({ page }) => {
  await openDemo(page);
  await page.evaluate(() => {
    const editor = (window as any).__VN_EDITOR_STORE__.getState();
    editor.renameScene(editor.sceneId, "Edited");
  });
  await (await linesMenu(page)).getByTestId("font-menu-add").click();
  await page.getByTestId("add-font-input").setInputFiles(font());
  await expect(page.getByTestId("add-font-file")).toHaveText("My Font.ttf");
  await page.evaluate(() => { window.dispatchEvent(new Event("mock-window-close")); });
  const question = page.getByTestId("confirm-dialog");
  await expect(question.getByTestId("confirm-cancel")).toBeFocused();
  await question.getByTestId("confirm-cancel").click();
  await expect(question).toHaveCount(0);
  // The font window is as it was, and still the only thing that takes keys.
  await expect(page.getByTestId("add-font-file")).toHaveText("My Font.ttf");
  await expect(page.locator(".shell")).toHaveAttribute("inert", "");
  await expect(page.getByTestId("add-font-cancel")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("add-font")).toHaveCount(0);
  await expect(page.locator(".shell")).not.toHaveAttribute("inert", "");
});

test("the words say what the font changes, and change once names have their own (#9efjegsa)", async ({ page }) => {
  await openDemo(page);
  const REST = {
    en: ["For lines and text without a font of its own", "The font for lines and all text without a font of its own."],
    ru: ["Для реплик и текста без своего шрифта", "Шрифт для реплик и всего текста, у которого нет своего шрифта."],
  };
  const setFonts = (fonts: object) => page.evaluate((next) => { const editor = (window as any).__VN_EDITOR_STORE__.getState(); editor.updateTheme({ ...editor.snapshot.theme, fonts: next }); }, fonts);
  const words = async (lang: string) => {
    await page.getByTestId("language-switch").selectOption(lang);
    const menu = await linesMenu(page);
    const line = await menu.getByTestId("font-menu-for").textContent();
    await menu.getByTestId("font-menu-add").click();
    const text = await page.getByTestId("add-font-for").textContent();
    await page.getByTestId("add-font-cancel").click();
    return [line, text];
  };
  // The demo gives names and menus their own.
  expect(await words("en")).toEqual(REST.en);
  expect(await words("ru")).toEqual(REST.ru);
  await setFonts({});
  expect(await words("en")).toEqual(["For all text in the game", "The font for all text in the game: lines, title, menus and buttons."]);
  expect(await words("ru")).toEqual(["Для всего текста игры", "Шрифт для всего текста игры: реплик, титула, меню и кнопок."]);
  await setFonts({ ui: { path: "assets/fonts/LiberationSerif-Regular.ttf", license: "assets/fonts/LiberationSerif-LICENSE.txt" } });
  expect(await words("ru")).toEqual(REST.ru);
});

test("a font file is not taken for the licence, by its name or by what is in it (#9efjegsa)", async ({ page }) => {
  await openDemo(page);
  await (await linesMenu(page)).getByTestId("font-menu-add").click();
  const window = page.getByRole("dialog", { name: "Add your own font" });
  const WORDS = "This is a font file, not a licence. Choose the licence text, usually OFL.txt.";
  await page.getByTestId("add-font-input").setInputFiles(font());
  await page.getByTestId("add-font-licence-input").setInputFiles(font("Bold.ttf"));
  await expect(window).toContainText(WORDS);
  await expect(window.getByTestId("add-font-accept")).toBeDisabled();
  await page.getByTestId("add-font-licence-input").setInputFiles({ ...licence, buffer: FONT });
  await window.getByTestId("add-font-accept").click();
  await expect(window).toContainText(WORDS);
  expect(await files(page)).not.toContain(MINE.path);
  await page.getByTestId("add-font-licence-input").setInputFiles(licence);
  await window.getByTestId("add-font-accept").click();
  await expect.poll(() => files(page)).toContain(MINE.path);
});
