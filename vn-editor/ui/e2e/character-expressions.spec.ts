// #uyiuu8kc: "+ Character" from `mira_neutral` makes Mira with the expression
// `neutral` and offers her other pictures; "+ Expression" adds any picture
// without leaving the stage.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";

type Lang = "en" | "ru";
type Win = { __VN_EDITOR_STORE__: { getState: () => any } };
const PICTURE = [...readFileSync(fileURLToPath(new URL("../../../examples/demo/assets/images/mira_smile.png", import.meta.url)))];

const T = {
  en: { open: "Open demo project", characters: "Characters", create: "+ Character", use: "Use selected", more: (name: string) => `More pictures for ${name}:`, add: ["Add 0 expressions", "Add 1 expression", "Add 2 expressions"], notNow: "Not now", expression: "+ Expression", name: "New expression name", confirm: "Add", undo: "Undo", note: (name: string) => `New character ${name} is in moment 1.` },
  ru: { open: "Открыть демо-проект", characters: "Персонажи", create: "+ Персонаж", use: "Выбрать", more: (name: string) => `Ещё картинки для ${name}:`, add: ["Добавить 0 эмоций", "Добавить 1 эмоцию", "Добавить 2 эмоции"], notNow: "Не сейчас", expression: "+ Эмоция", name: "Название новой эмоции", confirm: "Добавить", undo: "Отменить", note: (name: string) => `Новый персонаж ${name} — в моменте 1.` },
} as const;

const mira = (page: Page) => page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().snapshot.project.characters.mira ?? null);
const undo = (page: Page) => page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().undo());
const select = (page: Page, id: string) => page.evaluate((id) => (window as unknown as Win).__VN_EDITOR_STORE__.getState().setVisualSelectedId(id), id);
const inspector = (page: Page) => page.getByTestId("stage-inspector");
const offer = (page: Page) => page.getByTestId("stage-more-pictures");
const faces = (page: Page) => inspector(page).locator(".stage-faces button");

async function importPicture(page: Page, name: string) {
  await page.evaluate(async ({ name, bytes }) => {
    const state = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    await state.api.assetsImport({ kind: "image", sources: [{ kind: "bytes", name, bytes }] });
    await state.refreshAssets();
  }, { name, bytes: PICTURE });
}

async function pick(page: Page, lang: Lang, file: string) {
  const dialog = page.getByRole("dialog");
  await dialog.locator(".asset-picker-tile", { hasText: file }).click();
  await dialog.getByRole("button", { name: T[lang].use, exact: true }).click();
  await expect(dialog).toHaveCount(0);
}

async function openDemo(page: Page, lang: Lang) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript((locale) => localStorage.setItem("vn-editor-locale", locale), lang);
  await page.goto("/");
  await page.getByRole("button", { name: T[lang].open }).click();
  await page.waitForFunction(() => Boolean((window as unknown as Win).__VN_EDITOR_STORE__?.getState().sceneId));
}

/** "+ Character" from `mira_neutral.png` in the demo's first moment. The demo
 * has its own Mira who wears these pictures: she is taken out first. */
async function makeMira(page: Page, lang: Lang, more: string[] = []) {
  await openDemo(page, lang);
  await page.evaluate(() => {
    (window as unknown as Win).__VN_EDITOR_STORE__.getState().mutateProject((project: any) => {
      const { mira: _gone, ...characters } = project.characters;
      const scenes = Object.fromEntries(Object.entries(project.scenes).map(([id, scene]: [string, any]) =>
        [id, { ...scene, steps: scene.steps.filter((step: any) => step.character !== "mira" && step.speaker !== "mira") }]));
      return { ...project, characters, scenes };
    });
  });
  await page.getByTestId("moment-0").click();
  await expect(page.getByTestId("story-stage")).toHaveAttribute("data-stage-mode", "live", { timeout: 30_000 });
  for (const name of more) await importPicture(page, name);
  await select(page, null as unknown as string);
  const shelf = page.getByTestId("stage-shelf");
  await shelf.getByRole("radio", { name: T[lang].characters }).click();
  await shelf.getByRole("button", { name: T[lang].create }).click();
  await pick(page, lang, "mira_neutral");
  await expect(inspector(page)).toHaveAttribute("data-character", "mira");
}

/** The word the editor shows for the usual expression, `neutral` in the file. */
const plain = (lang: Lang) => (lang === "ru" ? "обычная" : "neutral");

for (const lang of ["en", "ru"] as const) {
  const text = T[lang];

  test(`${lang}: a character from mira_neutral is Mira, takes mira_smile from the offer and a third picture from the panel`, async ({ page }) => {
    await makeMira(page, lang);
    await expect(page.getByTestId("stage-character-name")).toHaveValue("Mira");
    await expect(page.getByTestId("stage-character-name")).toBeFocused();
    await expect(faces(page)).toHaveText([plain(lang)]);
    await expect(offer(page)).toContainText(text.more("Mira"));
    await expect(offer(page).getByRole("checkbox")).toHaveCount(1);
    await expect(offer(page).getByRole("checkbox", { name: "smile" })).toBeChecked();
    await offer(page).getByRole("button", { name: text.add[1], exact: true }).click();
    await expect(offer(page)).toHaveCount(0);
    await expect(faces(page)).toHaveText([plain(lang), "smile"]);

    // Any picture, with the name filled in from the file and free to change.
    await importPicture(page, "surprised.png");
    await inspector(page).getByRole("button", { name: text.expression, exact: true }).click();
    await pick(page, lang, "surprised");
    const name = inspector(page).getByLabel(text.name);
    await expect(name).toBeFocused();
    await expect(name).toHaveValue("surprised");
    // The name has a row of its own, wide enough to read.
    expect((await name.boundingBox())!.width).toBeGreaterThanOrEqual(140);
    await name.fill("shock");
    await inspector(page).getByTestId("stage-new-expression").getByRole("button", { name: text.confirm, exact: true }).click();
    await expect(faces(page)).toHaveText([plain(lang), "smile", "shock"]);
    expect((await mira(page)).expressions).toEqual({
      neutral: "assets/images/mira_neutral.png", smile: "assets/images/mira_smile.png", shock: "assets/images/surprised.png",
    });
    // Each addition is one Undo.
    await undo(page);
    await expect(faces(page)).toHaveText([plain(lang), "smile"]);
    await undo(page);
    await expect(faces(page)).toHaveText([plain(lang)]);
    // The face is on the character at a click.
    await page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().redo());
    await faces(page).nth(1).click();
    await expect(faces(page).nth(1)).toHaveAttribute("aria-pressed", "true");
  });

  test(`${lang}: the offer counts its ticks, and one Undo takes all added pictures back`, async ({ page }) => {
    await makeMira(page, lang, ["mira_sad.png"]);
    await expect(offer(page).getByRole("checkbox")).toHaveCount(2);
    await expect(offer(page).getByRole("button", { name: text.add[2], exact: true })).toBeEnabled();
    await offer(page).getByRole("checkbox", { name: "smile" }).uncheck();
    await expect(offer(page).getByRole("button", { name: text.add[1], exact: true })).toBeEnabled();
    await offer(page).getByRole("checkbox", { name: "sad" }).uncheck();
    await expect(offer(page).getByRole("button", { name: text.add[0], exact: true })).toBeDisabled();
    await offer(page).getByRole("checkbox", { name: "smile" }).check();
    await offer(page).getByRole("checkbox", { name: "sad" }).check();
    await offer(page).getByRole("button", { name: text.add[2], exact: true }).click();
    await expect.poll(async () => Object.keys((await mira(page)).expressions).sort()).toEqual(["neutral", "sad", "smile"]);
    await undo(page);
    await expect.poll(async () => Object.keys((await mira(page)).expressions)).toEqual(["neutral"]);
  });

  test(`${lang}: the offer stays until it is closed or another character or moment is selected`, async ({ page }) => {
    await makeMira(page, lang);
    // The background and back: still there. "Not now" closes it.
    await select(page, "game.background");
    await expect(offer(page)).toHaveCount(0);
    await select(page, "game.sprite.mira");
    await expect(offer(page)).toBeVisible();
    await offer(page).getByRole("button", { name: text.notNow, exact: true }).click();
    await expect(offer(page)).toHaveCount(0);
    expect(Object.keys((await mira(page)).expressions)).toEqual(["neutral"]);

    // A new offer, then another moment.
    await page.getByTestId("stage-note").getByRole("button", { name: text.undo }).click();
    await expect.poll(() => mira(page)).toBeNull();
    const shelf = page.getByTestId("stage-shelf");
    await shelf.getByRole("button", { name: text.create }).click();
    await pick(page, lang, "mira_neutral");
    await expect(offer(page)).toBeVisible();
    await page.getByTestId("moment-1").click();
    await page.getByTestId("moment-0").click();
    await select(page, "game.sprite.mira");
    await expect(inspector(page)).toHaveAttribute("data-character", "mira");
    await expect(offer(page)).toHaveCount(0);
  });

  // Undo right after she came, before the slow player has drawn her: she is out of
  // the project at once, the stage's own state follows about 0.15 s later. The
  // panel must not change then, under the picker opened in between (#7sqvr5up).
  test(`${lang}: the picture picker opened right after a quick Undo stays open`, async ({ page }) => {
    await page.addInitScript(() => {
      if (window !== window.top) return;
      window.addEventListener("message", (event) => {
        if ((window as any).__playerSilent) event.stopImmediatePropagation();
      }, true);
    });
    const silent = (on: boolean) => page.evaluate((value) => { (window as any).__playerSilent = value; }, on);
    const drawn = page.locator('[data-stage-item="game.sprite.mira"]');
    const selected = () => page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().visualSelectedId);
    await makeMira(page, lang);
    await expect(drawn).toBeAttached();
    await undo(page);
    await expect(drawn).toHaveCount(0);

    // She comes back; the player does not say so.
    await silent(true);
    await page.evaluate(() => {
      const state = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
      state.redo();
      state.setVisualSelectedId("game.sprite.mira");
    });
    await expect(inspector(page)).toHaveAttribute("data-character", "mira");
    // Both clicks in one go: the test's own second click may come too late.
    await page.evaluate(async (create) => {
      const find = () => [...document.querySelectorAll<HTMLElement>('[data-testid="stage-shelf"] button')].find((item) => item.textContent?.trim() === create);
      document.querySelector<HTMLElement>('[data-testid="history-undo"]')!.click();
      while (!find()) await new Promise((resolve) => window.requestAnimationFrame(resolve));
      find()!.click();
    }, text.create);
    expect(await mira(page)).toBeNull();
    await expect(page.getByRole("dialog")).toBeVisible();
    // The stage has followed: its state is without her.
    await expect(page.getByTestId("preview-frame")).toHaveAttribute("data-still-settled", "1");
    await expect.poll(selected).toBeNull();
    await silent(false);
    await pick(page, lang, "mira_neutral");
    await expect(inspector(page)).toHaveAttribute("data-character", "mira");
  });

  test(`${lang}: the "New character" note follows a rename and goes in its usual time`, async ({ page }) => {
    await makeMira(page, lang);
    const note = page.getByTestId("stage-note");
    await expect(note).toContainText(text.note("Mira"));
    await expect(page.getByTestId("stage-character-name")).toBeFocused();
    await page.keyboard.type("Mirabel");
    await expect(note).toContainText(text.note("Mirabel"));
    await expect(offer(page)).toContainText(text.more("Mirabel"));
    // 8 seconds after it came, since the author did something else (noteLife).
    await expect(note).toHaveCount(0, { timeout: 12_000 });
  });

  test(`${lang}: two pictures of one name dropped together make two characters with names of their own`, async ({ page }) => {
    await openDemo(page, lang);
    const shelf = page.getByTestId("stage-shelf");
    await shelf.getByRole("radio", { name: text.characters }).click();
    await shelf.getByTestId("shelf-scroll").evaluate((node, bytes) => {
      const files = new DataTransfer();
      for (const name of ["kira_neutral.png", "kira_smile.png"]) files.items.add(new File([new Uint8Array(bytes)], name, { type: "image/png" }));
      for (const type of ["dragenter", "dragover", "drop"]) node.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: files }));
    }, PICTURE);
    await expect(shelf.getByRole("button", { name: new RegExp(`Kira, ${plain(lang)}$`) })).toBeVisible();
    await expect(shelf.getByRole("button", { name: /Kira smile, smile$/ })).toBeVisible();
  });
}
