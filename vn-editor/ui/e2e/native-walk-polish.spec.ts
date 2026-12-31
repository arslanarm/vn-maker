// #vahqgpkx: small things from the native walk of 2026-12-27.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { lastPlayerShown } from "./player-ready";

type Win = { __VN_EDITOR_STORE__: { getState: () => any } };
const TEXT = {
  en: {
    open: "Open demo project", characters: "Characters", create: "+ Character", use: "Use selected",
    undo: "Undo", everywhere: "Changed in every scene.", imported: "Added 3 files. On the stage: Kai wave, Lena wave.",
    drop: "Import to the shelf: 3 files · characters also go on the stage", empty: "Empty", more: "More pictures for Kai",
  },
  ru: {
    open: "Открыть демо-проект", characters: "Персонажи", create: "+ Персонаж", use: "Выбрать",
    undo: "Отменить", everywhere: "Изменено во всех сценах.", imported: "Добавлено 3 файла. На сцене: Kai wave, Lena wave.",
    drop: "Импортировать на полку: 3 файла · персонажи встанут и на сцену", empty: "Пустая", more: "Ещё картинки для Kai",
  },
} as const;
type Lang = keyof typeof TEXT;

const images = fileURLToPath(new URL("../../../examples/demo/assets/images/", import.meta.url));
const FIGURE = [...readFileSync(`${images}mira_neutral.png`)];
const SCENERY = [...readFileSync(`${images}bg_rooftop.png`)];

const state = <T,>(page: Page, read: (state: any) => T) =>
  page.evaluate((body) => new Function("state", `return (${body})(state)`)((window as unknown as Win).__VN_EDITOR_STORE__.getState()), read.toString()) as Promise<T>;
const stage = (page: Page) => page.getByTestId("story-stage");
const nameField = (page: Page) => page.getByTestId("stage-character-name");
const steps = (page: Page) => state(page, (it) => it.snapshot.project.scenes[it.sceneId].steps) as Promise<any[]>;
const kai = (page: Page) => state(page, (it) => it.snapshot.project.characters.kai_wave?.display_name ?? null);

/** The demo's first scene as a background, whatever `more` adds, and two lines. */
async function open(page: Page, lang: Lang, more: unknown[] = [], width = 1280) {
  await page.setViewportSize({ width, height: 800 });
  await page.addInitScript((value) => localStorage.setItem("vn-editor-locale", value), lang);
  await page.goto("/");
  await page.getByRole("button", { name: TEXT[lang].open }).click();
  await page.waitForFunction(() => Boolean((window as unknown as Win).__VN_EDITOR_STORE__?.getState().sceneId));
  await page.evaluate((added) => {
    const { sceneId, mutateProject } = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    mutateProject((project: any) => {
      const scene = project.scenes[sceneId];
      return { ...project, scenes: { ...project.scenes, [sceneId]: { ...scene, steps: [
        ...scene.steps.filter((item: any) => item.type === "background").slice(0, 1),
        ...added,
        { type: "line", id: "one", text: "One" },
        { type: "line", id: "two", text: "" },
      ] } } };
    });
  }, more);
  await page.getByTestId("moment-0").click();
  await expect(stage(page)).toHaveAttribute("data-stage-mode", "live", { timeout: 30_000 });
  await expect(stage(page)).toHaveAttribute("data-pictures", "ready");
}

async function importPicture(page: Page, name: string) {
  await page.evaluate(async (file) => {
    const { api, refreshAssets } = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    await api.assetsImport({ kind: "image", sources: [{ kind: "bytes", ...file }] });
    await refreshAssets();
  }, { name, bytes: FIGURE });
}

/** "+ Character" with `kai_wave.png`: the cursor lands in the name. */
async function makeKai(page: Page, lang: Lang) {
  await importPicture(page, "kai_wave.png");
  const shelf = page.getByTestId("stage-shelf");
  await shelf.getByRole("radio", { name: TEXT[lang].characters }).click();
  await shelf.getByRole("button", { name: TEXT[lang].create }).click();
  const dialog = page.getByRole("dialog");
  await dialog.locator(".asset-picker-tile", { hasText: "kai_wave" }).click();
  await dialog.getByRole("button", { name: TEXT[lang].use, exact: true }).click();
  await expect(nameField(page)).toBeFocused();
  await expect(nameField(page)).toHaveValue("Kai wave");
}

/** The next keys come long after the last ones, without waiting. */
const pause = (page: Page) => page.evaluate(() => {
  const now = Date.now.bind(Date);
  Date.now = () => now() + 5_000;
});

async function dropFiles(page: Page, files: { name: string; bytes: number[] }[], fx: number, keys: object = {}, drop = true) {
  const transfer = await page.evaluateHandle((list) => {
    const data = new DataTransfer();
    for (const file of list) data.items.add(new File([new Uint8Array(file.bytes)], file.name, { type: "image/png" }));
    return data;
  }, files);
  const box = (await stage(page).boundingBox())!;
  const at = { clientX: box.x + box.width * fx, clientY: box.y + box.height / 2, ...keys };
  await stage(page).dispatchEvent("dragover", { dataTransfer: transfer, ...at });
  if (drop) await stage(page).dispatchEvent("drop", { dataTransfer: transfer, ...at });
}
const shows = async (page: Page) => (await steps(page)).filter((step) => step.type === "show");

const over = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
  a.x < b.x + b.width - 0.5 && a.x + a.width > b.x + 0.5 && a.y < b.y + b.height - 0.5 && a.y + a.height > b.y + 0.5;
const boxOf = async (item: Locator) => (await item.boundingBox())!;

/** A change of the dialogue box from the scene: one step, and the note. */
const widenBox = (page: Page, padding: number) => page.evaluate((value) => {
  const { snapshot, updateTheme } = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
  const theme = snapshot.theme;
  updateTheme({ ...theme, dialogue: { ...theme.dialogue, box: { ...theme.dialogue?.box, padding: { ...theme.dialogue?.box?.padding, left: value } } } });
}, padding);

for (const lang of ["en", "ru"] as const) {
  const text = TEXT[lang];

  test(`${lang}: Ctrl+Z right after "+ Character" takes the character back, Redo returns it`, async ({ page }) => {
    await open(page, lang);
    await makeKai(page, lang);
    await page.keyboard.press("Control+z");
    expect(await kai(page)).toBeNull();
    expect(await shows(page)).toEqual([]);
    // The field is gone: the stage has the keys, and they go on with the project's steps.
    await expect(stage(page)).toBeFocused();
    await page.keyboard.press("Control+Shift+z");
    expect(await kai(page)).toBe("Kai wave");
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+y");
    expect(await kai(page)).toBe("Kai wave");
    expect(await shows(page)).toHaveLength(1);
    // The buttons do the same as the keys.
    await page.getByTestId("history-undo").click();
    expect(await kai(page)).toBeNull();
    await page.getByTestId("history-redo").click();
    expect(await kai(page)).toBe("Kai wave");
  });

  for (const click of [false, true]) {
    test(`${lang}: a name typed with a pause is one step${click ? ", the field entered by a click" : ""}`, async ({ page }) => {
      await open(page, lang);
      await makeKai(page, lang);
      if (click) {
        await nameField(page).blur();
        await nameField(page).click({ clickCount: 3 });
      }
      await page.keyboard.type("An");
      await pause(page);
      await page.keyboard.type("na");
      expect(await kai(page)).toBe("Anna");
      await page.keyboard.press("Control+z");
      expect(await kai(page)).toBe("Kai wave");
      await expect(nameField(page)).toBeFocused();
      await page.keyboard.press("Control+z");
      expect(await kai(page)).toBeNull();
    });
  }

  test(`${lang}: each visit to the name is a step of its own, and a name typed back leaves none`, async ({ page }) => {
    await open(page, lang);
    await makeKai(page, lang);
    await page.keyboard.type("Anna");
    await nameField(page).blur();
    await nameField(page).focus();
    await page.keyboard.press("End");
    await page.keyboard.type("bel");
    expect(await kai(page)).toBe("Annabel");
    // Typed back to where this visit began, then on: still this visit's step.
    for (let n = 0; n < 3; n += 1) await page.keyboard.press("Backspace");
    expect(await kai(page)).toBe("Anna");
    await pause(page);
    await page.keyboard.type("!");
    await page.keyboard.press("Control+z");
    expect(await kai(page)).toBe("Anna");
    await page.keyboard.type("x");
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Control+z");
    expect(await kai(page)).toBe("Kai wave");
    await page.keyboard.press("Control+z");
    expect(await kai(page)).toBeNull();
  });

  test(`${lang}: a draft's name goes by the same rule, and its form closes with its character`, async ({ page }) => {
    await open(page, lang);
    await makeKai(page, lang);
    await importPicture(page, "kai_sad.png");
    await page.getByTestId("stage-add-expression").click();
    const dialog = page.getByRole("dialog");
    await dialog.locator(".asset-picker-tile", { hasText: "kai_sad" }).click();
    await dialog.getByRole("button", { name: text.use, exact: true }).click();
    const form = page.getByTestId("stage-new-expression");
    const field = form.locator("input");
    await expect(field).toBeFocused();
    const filled = await field.inputValue();
    // Typed: the field's own Undo comes first.
    await page.keyboard.type("x");
    await page.keyboard.press("Control+z");
    await expect(field).toHaveValue(filled);
    expect(await kai(page)).toBe("Kai wave");
    // Entered again and untouched: the project's.
    await field.blur();
    await field.focus();
    await page.keyboard.press("Control+z");
    expect(await kai(page)).toBeNull();
    await expect(form).toHaveCount(0);
    await expect(stage(page)).toBeFocused();
  });

  test(`${lang}: Ctrl+Z in a line on the stage takes back exactly one step`, async ({ page }) => {
    await open(page, lang);
    for (const words of ["First", "Second"]) {
      await page.evaluate((value) => {
        const { sceneId, mutateProject } = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
        mutateProject((project: any) => ({ ...project, meta: { ...project.meta, title: value } }));
        return sceneId;
      }, words);
      await pause(page);
    }
    const line = await boxOf(page.locator('[data-stage-item="game.dialogue.text"]'));
    await page.mouse.click(line.x + 10, line.y + 10);
    await expect(page.locator(".stage-text-field")).toBeFocused();
    await page.keyboard.press("Control+z");
    expect(await state(page, (it) => it.snapshot.project.meta.title)).toBe("First");
  });

  test(`${lang}: a character's picture dropped from a folder stands where it was let go`, async ({ page }) => {
    await open(page, lang);
    const one = [{ name: "kai_wave.png", bytes: FIGURE }];
    const before = await steps(page);
    await dropFiles(page, one, 0.35);
    await expect.poll(async () => (await shows(page)).length).toBe(1);
    expect((await shows(page))[0].position.x).toBeCloseTo(0.35, 1);
    await page.getByTestId("stage-note").getByRole("button", { name: text.undo }).click();
    expect(await steps(page)).toEqual(before);
    // Near a usual place it takes it, as a tile does; Alt lets it stand freely.
    await dropFiles(page, one, 0.19);
    await expect.poll(async () => (await shows(page))[0]?.position).toBe("left");
    await page.getByTestId("stage-note").getByRole("button", { name: text.undo }).click();
    await dropFiles(page, one, 0.19, { altKey: true });
    await expect.poll(async () => (await shows(page))[0]?.position?.x ?? 0).toBeCloseTo(0.19, 2);
  });

  test(`${lang}: under a close camera the dropped picture still stands under the pointer`, async ({ page }) => {
    await open(page, lang, [{ type: "camera", id: "cam", zoom: 2, x: 0.5, y: 0.5, duration_ms: 0 }]);
    // The stage counts the place by the camera the player has reported.
    const background = page.locator('[data-stage-item="game.background"]');
    await expect.poll(async () => (await boxOf(background)).width / (await boxOf(stage(page))).width).toBeGreaterThan(1.9);
    await dropFiles(page, [{ name: "kai_wave.png", bytes: FIGURE }], 0.7);
    await expect.poll(async () => (await shows(page)).length).toBe(1);
    // A new picture needs a new page: the stage names Kai once that has come.
    await lastPlayerShown(page);
    const item = page.locator('[data-stage-item="game.sprite.kai_wave"]');
    await expect(item).toBeAttached();
    await expect.poll(async () => {
      const at = await boxOf(item);
      const on = await boxOf(stage(page));
      return Math.abs((at.x + at.width / 2 - on.x) / on.width - 0.7);
    }).toBeLessThan(0.03);
  });

  test(`${lang}: of several files the characters come onto the stage in one step, the first where it was let go`, async ({ page }) => {
    await open(page, lang);
    const before = await state(page, (it) => it.snapshot.project);
    const files = [{ name: "bg_sea.png", bytes: SCENERY }, { name: "kai_wave.png", bytes: FIGURE }, { name: "lena_wave.png", bytes: FIGURE }];
    await dropFiles(page, files, 0.35, {}, false);
    await expect(page.getByTestId("stage-drop")).toHaveText(text.drop);
    await dropFiles(page, files, 0.35);
    await expect(page.getByTestId("stage-note")).toContainText(text.imported);
    const shown = await shows(page);
    expect(shown.map((step) => step.character)).toEqual(["kai_wave", "lena_wave"]);
    expect(shown[0].position.x).toBeCloseTo(0.35, 1);
    expect(["center", "right"]).toContain(shown[1].position);
    await expect(page.getByTestId("stage-inspector")).toHaveAttribute("data-character", "lena_wave");
    // The scenery only went to the shelf.
    expect((await steps(page)).filter((step) => step.type === "background")).toHaveLength(1);
    await page.getByTestId("stage-note").getByRole("button", { name: text.undo }).click();
    expect(await state(page, (it) => it.snapshot.project)).toEqual(before);
  });

  test(`${lang}: several pictures of one character dropped together make one character`, async ({ page }) => {
    await open(page, lang);
    await dropFiles(page, [{ name: "kai_wave.png", bytes: FIGURE }, { name: "kai_sad.png", bytes: FIGURE }], 0.35);
    await expect(page.getByTestId("stage-inspector")).toHaveAttribute("data-character", "kai");
    expect((await shows(page)).map((step) => step.character)).toEqual(["kai"]);
    expect(await state(page, (it) => Object.keys(it.snapshot.project.characters).filter((id) => id.startsWith("kai")))).toEqual(["kai"]);
    // The other picture is offered as an expression.
    await expect(page.getByTestId("stage-inspector")).toContainText(text.more);
  });

  test(`${lang}: the row under the preview never overlaps itself, at any window width`, async ({ page }) => {
    // A camera step has both play buttons.
    await open(page, lang, [{ type: "camera", id: "cam", zoom: 1.2, x: 0.5, y: 0.5, duration_ms: 500 }]);
    await page.getByTestId("strip-mode-toggle").click();
    await page.getByTestId("strip-step-1").click();
    await expect(page.getByTestId("preview-play")).toBeVisible();
    for (const width of [1600, 1361, 1280, 1180, 1100, 1024, 960, 901, 900, 800, 700]) {
      await page.setViewportSize({ width, height: 800 });
      const bad = await page.evaluate(() => {
        const items = [...document.querySelectorAll<HTMLElement>(".step-preview-bar :is(strong, button, select, span), .v2-strip-tools button")]
          .filter((item) => item.getClientRects().length > 0)
          .map((item) => ({ name: item.textContent!.slice(0, 20), rect: item.getBoundingClientRect() }));
        return items.flatMap((a, index) => items.slice(index + 1)
          .filter((b) => a.rect.left < b.rect.right - 0.5 && a.rect.right > b.rect.left + 0.5 && a.rect.top < b.rect.bottom - 0.5 && a.rect.bottom > b.rect.top + 0.5)
          .map((b) => `${a.name} × ${b.name}`));
      });
      expect(bad, `${width}`).toEqual([]);
    }
    // The aspect is still chosen, from the list that stands in for the buttons.
    const list = page.getByTestId("preview-aspect-select");
    await expect(list).toBeVisible();
    await list.selectOption("4:3");
    await expect(page.locator('[data-aspect="4:3"]')).toHaveClass(/active/);
  });

  test(`${lang}: "Changed in every scene" leaves the dialogue box and the quick buttons alone`, async ({ page }) => {
    await open(page, lang);
    const cards = await boxOf(page.getByTestId("moment-0"));
    const note = page.locator(".stage-note-all");
    for (const [width, place] of [[1280, "row"], [1440, "row"], [960, "top"]] as const) {
      await page.setViewportSize({ width, height: 800 });
      await expect(stage(page)).toHaveAttribute("data-stage-frames", "ready");
      const before = await state(page, (it) => it.snapshot.theme?.dialogue?.box?.padding?.left ?? null);
      await widenBox(page, 44);
      await expect(note).toContainText(text.everywhere);
      await expect(note).toHaveClass(new RegExp(`stage-note-${place}`));
      await expect(stage(page)).toHaveAttribute("data-stage-frames", "ready");
      const at = await boxOf(note);
      // Under the preview it covers nothing of the game, so no quick button
      // either; at the top it keeps to the upper third, clear of the box.
      const on = await boxOf(stage(page));
      if (place === "row") expect(over(at, on), `${width} stage`).toBe(false);
      else expect(at.y + at.height).toBeLessThan(on.y + on.height / 3);
      expect(over(at, await boxOf(page.locator('[data-stage-item="game.dialogue.box"]'))), `${width} box`).toBe(false);
      const others = page.locator(".step-preview-head button:visible, .step-preview-aspects :is(button, select):visible, .v2-strip-tools button, .v2-moment-card, [data-testid=visual-reset-position]");
      for (const item of await others.all()) expect(over(at, await boxOf(item)), `${width} ${await item.textContent()}`).toBe(false);
      if (width === 1280) expect(await boxOf(page.getByTestId("moment-0"))).toEqual(cards);
      await note.getByRole("button", { name: text.undo }).click();
      await expect(note).toHaveCount(0);
      expect(await state(page, (it) => it.snapshot.theme?.dialogue?.box?.padding?.left ?? null)).toBe(before);
    }
  });

  test(`${lang}: a pointer left on a character frames nothing while a line is typed`, async ({ page }) => {
    await open(page, lang, [{ type: "show", id: "enter", character: "anna", expression: "neutral", position: "center" }]);
    const anna = await boxOf(page.locator('[data-stage-item="game.sprite.anna"]'));
    const line = await boxOf(page.locator('[data-stage-item="game.dialogue.text"]'));
    await page.mouse.click(line.x + 10, line.y + 10);
    await expect(page.locator(".stage-text-field")).toBeFocused();
    await page.mouse.move(anna.x + anna.width / 2, anna.y + 30, { steps: 3 });
    await page.keyboard.type("Hi ");
    await expect(page.getByTestId("stage-selected")).toHaveCount(1);
    await expect(page.getByTestId("stage-hover")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.mouse.move(anna.x + anna.width / 2, anna.y + 40, { steps: 3 });
    await expect(page.getByTestId("stage-hover")).toHaveAttribute("data-stage-id", "game.sprite.anna");
  });

  test(`${lang}: cut names end in "…" with the whole name in the tooltip; an empty line's card is not cut`, async ({ page }) => {
    await open(page, lang);
    await page.getByTestId("strip-mode-toggle").click();
    const card = page.getByTestId("strip-step-2").locator("em");
    await expect(card).toHaveText(text.empty);
    expect(await card.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);

    const long = "theme_button_with_a_very_long_name.png";
    await importPicture(page, long);
    const shelf = page.getByTestId("stage-shelf");
    await page.getByTestId("strip-mode-toggle").click();
    await page.getByTestId("moment-0").click();
    if (await page.getByTestId("stage-back").isVisible()) await page.getByTestId("stage-back").click();
    await shelf.getByRole("radio", { name: text.characters }).click();
    const tile = shelf.getByTestId("shelf-tile").first();
    await expect(tile).toHaveAttribute("title", (await tile.locator("span").last().textContent())!);
    await shelf.getByRole("button", { name: text.create }).click();
    const picture = page.getByRole("dialog").locator(".asset-picker-tile", { hasText: long.replace(".png", "") });
    await expect(picture).toHaveAttribute("title", long);
    const label = picture.locator("span").last();
    await expect(label).toHaveCSS("text-overflow", "ellipsis");
    const [inner, outer] = [await boxOf(label), await boxOf(picture)];
    expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width);
  });
}
