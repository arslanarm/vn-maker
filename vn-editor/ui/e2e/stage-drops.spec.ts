import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test, type Locator, type Page } from "@playwright/test";

// Shelf and file drops on the stage: a picture as a background or a
// character (F6), a character made from the shelf (F7), files from the
// computer (F12), the sound note and ♪ (F13), the order of steps (F19).

type Step = { id: string; type: string; character?: string; asset?: string; position?: unknown; speaker?: string | null };
type Character = { id: string; display_name: string; expressions: Record<string, string> };
type Project = { scenes: Record<string, { steps: Step[] }>; characters: Record<string, Character> };
type EditorState = {
  sceneId: string;
  visualSelectedId: string | null;
  snapshot: { project: Project; assets: { path: string }[] };
  undo(): void;
  mutateProject(change: (project: Project) => Project): void;
};

const images = fileURLToPath(new URL("../../../examples/demo/assets/images/", import.meta.url));
const audio = fileURLToPath(new URL("../../../examples/demo/assets/audio/", import.meta.url));
/** A character picture with see-through edges, and an opaque background. */
const CHARACTER_BYTES = [...readFileSync(`${images}mira_neutral.png`)];
const BACKGROUND_BYTES = [...readFileSync(`${images}bg_rooftop.png`)];
const SOUND_BYTES = [...readFileSync(`${audio}door_close.ogg`)];

const TEXT = {
  en: {
    open: "Open demo project",
    pictureCharacter: "Show as a character: kai wave · Shift — make it the background",
    pictureBackground: "Change the background from this moment on · Shift — show as a character",
    characters: "Characters",
    audio: "Sound",
    empty: "Nothing here yet.",
    newCharacter: "+ Character",
    useSelected: "Use selected",
    madeNote: "New character Kai wave is in moment 1.",
    soundsBadge: "Sounds: door close, chime",
    filePicture: "Show the picture as the background or a character, by its look · Shift — the other one",
    importTwo: "Import to the shelf: 2 files · characters also go on the stage",
    imported: "Added 2 files — they're on the shelf",
    background: "Background changed.",
    undo: "Undo",
    sound: "Sound door_close is in moment 2.",
    soundBadge: "Sound: door close",
  },
  ru: {
    open: "Открыть демо-проект",
    pictureCharacter: "Показать как персонажа: kai wave · Shift — сделать фоном",
    pictureBackground: "Сменить фон с этого момента · Shift — показать как персонажа",
    characters: "Персонажи",
    audio: "Звук",
    empty: "Здесь пока пусто.",
    newCharacter: "+ Персонаж",
    useSelected: "Выбрать",
    madeNote: "Новый персонаж Kai wave — в моменте 1.",
    soundsBadge: "Звуки: door close, chime",
    filePicture: "Показать картинку фоном или персонажем — по её виду · Shift — наоборот",
    importTwo: "Импортировать на полку: 2 файла · персонажи встанут и на сцену",
    imported: "Добавлено 2 файла — они на полке",
    background: "Фон сменён.",
    undo: "Отменить",
    sound: "Звук door_close — в моменте 2.",
    soundBadge: "Звук: door close",
  },
} as const;

const store = (page: Page) =>
  page.evaluateHandle(() => (window as unknown as { __VN_EDITOR_STORE__: { getState(): EditorState } }).__VN_EDITOR_STORE__);

async function project(page: Page): Promise<Project> {
  return (await store(page)).evaluate((it) => it.getState().snapshot.project);
}
async function steps(page: Page): Promise<Step[]> {
  return (await store(page)).evaluate((it) => it.getState().snapshot.project.scenes[it.getState().sceneId].steps);
}

/** The demo with this scene: a background, a first line, a second line. */
async function openStage(page: Page, locale: "en" | "ru", { noCharacters = false } = {}) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
  await page.goto("/");
  await page.getByRole("button", { name: TEXT[locale].open }).click();
  await page.waitForFunction(() =>
    Boolean((window as unknown as { __VN_EDITOR_STORE__?: { getState(): EditorState } }).__VN_EDITOR_STORE__?.getState().sceneId),
  );
  await (await store(page)).evaluate((it, empty) => {
    const { sceneId, mutateProject } = it.getState();
    mutateProject((all) => {
      const scenes = Object.fromEntries(Object.entries(all.scenes).map(([id, scene]) => {
        if (id !== sceneId) return [id, empty ? { ...scene, steps: [] } : scene];
        const backgrounds = scene.steps.filter((step) => step.type === "background").slice(0, 1);
        return [id, { ...scene, steps: [
          ...backgrounds,
          { type: "line", id: "one", text: "One" },
          { type: "line", id: "two", text: "Two" },
        ] }];
      }));
      return { ...all, scenes, characters: empty ? {} : all.characters };
    });
  }, noCharacters);
  const stage = page.getByTestId("story-stage");
  await page.getByTestId("moment-0").click();
  await expect(stage).toHaveAttribute("data-stage-mode", "live", { timeout: 30_000 });
  return stage;
}

/** Puts a file into the project as if imported from the Library. */
async function importPicture(page: Page, name: string, bytes: number[]) {
  await (await store(page)).evaluate(async (it, file) => {
    const state = it.getState() as EditorState & { api: { assetsImport(req: unknown): Promise<unknown> }; refreshAssets(): Promise<void> };
    await state.api.assetsImport({ kind: "image", sources: [{ kind: "bytes", name: file.name, bytes: file.bytes }] });
    await state.refreshAssets();
  }, { name, bytes });
}

async function dragTile(page: Page, tile: Locator, stage: Locator, fx: number, fy: number) {
  await tile.scrollIntoViewIfNeeded();
  const from = (await tile.boundingBox())!;
  const to = (await stage.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(from.x - 30, from.y + 20, { steps: 3 });
  await page.mouse.move(to.x + to.width * fx, to.y + to.height * fy, { steps: 4 });
}

/** Files dragged in from the computer: a DataTransfer built in the page. */
async function dropFiles(page: Page, target: Locator, files: { name: string; type: string; bytes: number[] }[], drop = true) {
  const transfer = await page.evaluateHandle((list) => {
    const data = new DataTransfer();
    for (const file of list) data.items.add(new File([new Uint8Array(file.bytes)], file.name, { type: file.type }));
    return data;
  }, files);
  const box = (await target.boundingBox())!;
  const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
  await target.dispatchEvent("dragover", { dataTransfer: transfer, ...at });
  if (drop) await target.dispatchEvent("drop", { dataTransfer: transfer, ...at });
}

for (const locale of ["en", "ru"] as const) {
  const text = TEXT[locale];

  test(`a picture goes on as a character where it is let go, Shift makes it the background (F6, ${locale})`, async ({ page }) => {
    const stage = await openStage(page, locale);
    await importPicture(page, "kai_wave.png", CHARACTER_BYTES);
    const before = await project(page);
    const shelf = page.getByTestId("stage-shelf");
    const tile = shelf.locator('[data-shelf-item="picture:assets/images/kai_wave.png"]');
    const label = page.getByTestId("stage-drop");

    await dragTile(page, tile, stage, 0.3, 0.5);
    await expect(label).toHaveText(text.pictureCharacter);
    await expect(page.getByTestId("stage-drop-character")).toBeVisible();
    await page.keyboard.down("Shift");
    await expect(label).toHaveText(text.pictureBackground);
    await expect(page.getByTestId("stage-drop-character")).toHaveCount(0);
    await page.keyboard.up("Shift");
    await expect(label).toHaveText(text.pictureCharacter);
    await page.mouse.up();

    const after = await project(page);
    expect(after.characters.kai_wave).toEqual({ id: "kai_wave", display_name: "Kai wave", expressions: { neutral: "assets/images/kai_wave.png" } });
    const show = (await steps(page)).find((step) => step.type === "show")!;
    expect(show.character).toBe("kai_wave");
    // Where it was let go, not the usual place in the middle.
    expect(show.position).not.toBe("center");
    // Dropped at x = 0.3, it stands at 0.3 (QA minor, #ns9fqdp9).
    expect(Math.abs((show.position as { x: number }).x - 0.3)).toBeLessThan(0.03);
    expect((await steps(page)).map((step) => step.type)).toEqual(["background", "show", "line", "line"]);
    // The panel is open on the new character, with the cursor in its name.
    await expect(page.getByTestId("stage-inspector")).toHaveAttribute("data-character", "kai_wave");
    await expect(page.getByTestId("stage-character-name")).toBeFocused();
    await page.keyboard.type("Kai");
    expect((await project(page)).characters.kai_wave.display_name).toBe("Kai");

    await page.getByTestId("stage-character-name").blur();
    // Undo the name first, then one more Undo takes the whole drop back.
    await (await store(page)).evaluate((it) => { while (it.getState().snapshot.project.characters.kai_wave?.display_name !== "Kai wave") it.getState().undo(); });
    await (await store(page)).evaluate((it) => it.getState().undo());
    expect(await project(page)).toEqual(before);

    // With Shift held at the release, the same picture becomes the background.
    await (await store(page)).evaluate((it) => (it.getState() as EditorState & { setVisualSelectedId(id: string | null): void }).setVisualSelectedId(null));
    await dragTile(page, tile, stage, 0.5, 0.4);
    await page.keyboard.down("Shift");
    await expect(label).toHaveText(text.pictureBackground);
    await page.mouse.up();
    await page.keyboard.up("Shift");
    const changed = await steps(page);
    expect(changed.filter((step) => step.type === "background").map((step) => step.asset)).toEqual(["assets/images/kai_wave.png"]);
    expect((await project(page)).characters.kai_wave).toBeUndefined();
  });

  test(`the empty Characters shelf makes a character from a picture (F7, ${locale})`, async ({ page }) => {
    await openStage(page, locale, { noCharacters: true });
    await importPicture(page, "kai_wave.png", CHARACTER_BYTES);
    const shelf = page.getByTestId("stage-shelf");
    await shelf.getByRole("radio", { name: text.characters }).click();
    await expect(shelf.getByText(text.empty)).toBeVisible();

    const before = await project(page);
    await shelf.getByRole("button", { name: text.newCharacter }).click();
    const dialog = page.getByRole("dialog");
    await dialog.locator(".asset-picker-tile", { hasText: "kai_wave" }).click();
    await dialog.getByRole("button", { name: text.useSelected, exact: true }).click();
    await expect(dialog).toHaveCount(0);

    await expect.poll(async () => (await project(page)).characters.kai_wave?.display_name).toBe("Kai wave");
    await expect(page.getByTestId("stage-inspector")).toHaveAttribute("data-character", "kai_wave");
    await expect(page.getByTestId("stage-character-name")).toBeFocused();
    await expect.poll(async () =>
      (await steps(page)).filter((step) => step.type === "show").map((step) => step.character),
    ).toEqual(["kai_wave"]);
    // The note says what happened; one Undo takes back the character and its step.
    const note = page.getByTestId("stage-note");
    await expect(note).toContainText(text.madeNote);
    await note.getByRole("button", { name: text.undo }).click();
    await expect.poll(() => project(page)).toEqual(before);
    await shelf.getByRole("radio", { name: text.characters }).click();
    await expect(shelf.getByText(text.empty)).toBeVisible();
    await expect.poll(async () => (await project(page)).characters).toEqual({});
  });

  test(`a picture dropped on the empty Characters shelf becomes a character (F7, ${locale})`, async ({ page }) => {
    await openStage(page, locale, { noCharacters: true });
    const shelf = page.getByTestId("stage-shelf");
    await shelf.getByRole("radio", { name: text.characters }).click();
    await expect(shelf.getByText(text.empty)).toBeVisible();
    const before = await project(page);
    await dropFiles(page, shelf.getByTestId("shelf-scroll"), [{ name: "kai_wave.png", type: "image/png", bytes: CHARACTER_BYTES }]);
    await expect(page.getByTestId("stage-inspector")).toHaveAttribute("data-character", "kai_wave");
    expect((await project(page)).characters.kai_wave?.expressions).toEqual({ neutral: "assets/images/kai_wave.png" });
    // Same as "+ Character": a note, and one Undo takes back the character and its step.
    const note = page.getByTestId("stage-note");
    await expect(note).toContainText(text.madeNote);
    await note.getByRole("button", { name: text.undo }).click();
    expect(await project(page)).toEqual(before);
    expect((await project(page)).characters).toEqual({});
  });

  test(`files from the computer: one goes on the moment, a background and a sound only to the shelf (F12, ${locale})`, async ({ page }) => {
    const stage = await openStage(page, locale);
    const label = page.getByTestId("stage-drop");
    const before = await steps(page);

    // A background and a sound: imported, nothing on the stage, a note without Undo.
    // (Several characters do go on the stage: native-walk-polish.spec.ts.)
    const two = [
      { name: "bg_new.png", type: "image/png", bytes: BACKGROUND_BYTES },
      { name: "knock.ogg", type: "audio/ogg", bytes: SOUND_BYTES },
    ];
    await dropFiles(page, stage, two, false);
    await expect(label).toHaveText(text.importTwo);
    await dropFiles(page, stage, two);
    await expect(label).toHaveCount(0);
    const note = page.getByTestId("stage-note");
    await expect(note).toContainText(text.imported);
    await expect(note.getByRole("button")).toHaveCount(0);
    expect(await steps(page)).toEqual(before);
    const assets = await (await store(page)).evaluate((it) => it.getState().snapshot.assets.map((asset) => asset.path));
    expect(assets).toEqual(expect.arrayContaining(["assets/images/bg_new.png", "assets/audio/knock.ogg"]));

    // One picture: like a shelf picture, an opaque one is the background.
    const one = [{ name: "bg_dusk.png", type: "image/png", bytes: BACKGROUND_BYTES }];
    await dropFiles(page, stage, one, false);
    await expect(label).toHaveText(text.filePicture);
    await dropFiles(page, stage, one);
    await expect(note).toContainText(text.background);
    expect((await steps(page)).filter((step) => step.type === "background").map((step) => step.asset)).toEqual(["assets/images/bg_dusk.png"]);
    // Undo takes the step back; the file stays in the library.
    await note.getByRole("button", { name: text.undo }).click();
    expect(await steps(page)).toEqual(before);
    const kept = await (await store(page)).evaluate((it) => it.getState().snapshot.assets.map((asset) => asset.path));
    expect(kept).toContain("assets/images/bg_dusk.png");
  });

  test(`a sound drop says where it went and the card shows ♪ at 1280 (F13, ${locale})`, async ({ page }) => {
    const stage = await openStage(page, locale);
    await page.getByTestId("moment-1").click();
    const shelf = page.getByTestId("stage-shelf");
    await shelf.getByRole("radio", { name: text.audio }).click();
    const tile = shelf.locator('[data-shelf-item="sound:assets/audio/door_close.ogg"]');
    await dragTile(page, tile, stage, 0.5, 0.4);
    // Named as on its tile, not as its file.
    await expect(page.getByTestId("stage-drop")).toContainText("door close");
    await page.mouse.up();
    const note = page.getByTestId("stage-note");
    await expect(note).toContainText(text.sound);
    const badge = page.getByTestId("moment-sound-1");
    await expect(badge).toBeVisible();
    await expect(badge).toHaveText("♪");
    await expect(badge).toHaveAccessibleName(text.soundBadge);
    // The badge is inside its small card.
    const card = (await page.getByTestId("moment-1").boundingBox())!;
    const mark = (await badge.boundingBox())!;
    expect(mark.x + mark.width).toBeLessThanOrEqual(card.x + card.width);
    // Two sounds: ♪2, both named.
    await dragTile(page, shelf.locator('[data-shelf-item="sound:assets/audio/chime.mp3"]'), stage, 0.5, 0.4);
    await page.mouse.up();
    await expect(badge).toHaveText("♪2");
    await expect(badge).toHaveAccessibleName(text.soundsBadge);
    // The note's Undo takes back the last drop. Any undo closes the note (it
    // speaks of a change that is gone), so the store undo comes second.
    await page.getByTestId("stage-note").getByRole("button", { name: text.undo }).click();
    await expect(badge).toHaveText("♪");
    await (await store(page)).evaluate((it) => it.getState().undo());
    await expect(badge).toHaveCount(0);
  });

  test(`a character dropped after a background in a moment comes after it (F19, ${locale})`, async ({ page }) => {
    const stage = await openStage(page, locale);
    await page.getByTestId("moment-1").click();
    const shelf = page.getByTestId("stage-shelf");
    const current = (await steps(page)).find((step) => step.type === "background")!.asset!;
    await dragTile(page, shelf.locator(`[data-shelf-item^="picture:"][data-shelf-item*="/bg_"]:not([data-shelf-item$="${current}"])`).first(), stage, 0.5, 0.4);
    await page.mouse.up();
    await shelf.getByRole("radio", { name: text.characters }).click();
    await dragTile(page, shelf.locator('[data-shelf-item^="character:"][data-shelf-item*="mira"]').first(), stage, 0.7, 0.5);
    await page.mouse.up();
    expect((await steps(page)).map((step) => step.type)).toEqual(["background", "line", "background", "show", "line"]);
  });
}
