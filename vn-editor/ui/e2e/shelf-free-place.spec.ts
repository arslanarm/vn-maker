import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";

// A character added without pointing at a place takes a free usual one, and
// another expression of one on the stage changes only its picture (#earapi65).

type Step = { id: string; type: string; character?: string; expression?: string; position?: unknown; scale?: number; text?: string };
type Scene = { steps: Step[]; exit: unknown };
type Character = { id: string; display_name: string; expressions: Record<string, string> };
type Project = { meta: { start_scene: string }; scenes: Record<string, Scene>; characters: Record<string, Character> };
type EditorState = {
  sceneId: string;
  visualSelectedId: string | null;
  snapshot: { project: Project };
  selectScene(id: string): void;
  mutateProject(change: (project: Project) => Project): void;
};

const CHARACTER_BYTES = [
  ...readFileSync(fileURLToPath(new URL("../../../examples/demo/assets/images/mira_neutral.png", import.meta.url))),
];

const TEXT = {
  en: { open: "Open demo project", characters: "Characters", place: "Place X" },
  ru: { open: "Открыть демо-проект", characters: "Персонажи", place: "Место X" },
} as const;

const store = (page: Page) =>
  page.evaluateHandle(() => (window as unknown as { __VN_EDITOR_STORE__: { getState(): EditorState } }).__VN_EDITOR_STORE__);

const steps = async (page: Page): Promise<Step[]> =>
  (await store(page)).evaluate((it) => it.getState().snapshot.project.scenes[it.getState().sceneId].steps);

/** Who is shown, where, in the order of the steps. */
const shown = async (page: Page) =>
  (await steps(page)).filter((step) => step.type === "show").map((step) => [step.character, step.position]);

/** The start scene: a background and two lines, nobody on the stage. Cast: Anna
 * and Mira of the demo, and two more. */
async function openStage(page: Page, locale: "en" | "ru") {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
  await page.goto("/");
  await page.getByRole("button", { name: TEXT[locale].open }).click();
  await page.waitForFunction(() =>
    Boolean((window as unknown as { __VN_EDITOR_STORE__?: { getState(): EditorState } }).__VN_EDITOR_STORE__?.getState().sceneId),
  );
  await (await store(page)).evaluate((it) => {
    const { sceneId, mutateProject } = it.getState();
    mutateProject((all) => {
      const scene = all.scenes[sceneId];
      const backgrounds = scene.steps.filter((step) => step.type === "background").slice(0, 1);
      const extra = (id: string, name: string) => ({ ...all.characters.mira, id, display_name: name });
      return {
        ...all,
        characters: { ...all.characters, kai: extra("kai", "Kai"), lena: extra("lena", "Lena") },
        scenes: { ...all.scenes, [sceneId]: { ...scene, steps: [
          ...backgrounds,
          { type: "line", id: "one", text: "One" },
          { type: "line", id: "two", text: "Two" },
        ] } },
      };
    });
  });
  await page.getByTestId("moment-0").click();
  await expect(page.getByTestId("story-stage")).toHaveAttribute("data-stage-mode", "live", { timeout: 30_000 });
}

const item = (page: Page, character: string) => page.locator(`[data-stage-item="game.sprite.${character}"]`);

/** A click on the first tile with this name. */
async function clickTile(page: Page, locale: "en" | "ru", name: string) {
  const back = page.getByTestId("stage-back");
  if (await back.isVisible()) await back.click();
  const shelf = page.getByTestId("stage-shelf");
  await shelf.getByRole("radio", { name: TEXT[locale].characters }).click();
  await shelf.getByTestId("shelf-tile").filter({ hasText: name }).first().click();
}

async function centreX(page: Page, character: string) {
  const stage = (await page.getByTestId("story-stage").boundingBox())!;
  const box = await item(page, character).boundingBox();
  return box ? (box.x + box.width / 2 - stage.x) / stage.width : Number.NaN;
}

for (const locale of ["en", "ru"] as const) {
  test(`characters added by click take the centre, the right, the left, then share (${locale})`, async ({ page }) => {
    await openStage(page, locale);
    const panel = page.getByTestId("stage-inspector");
    const names = await (await store(page)).evaluate((it) => {
      const { characters } = it.getState().snapshot.project;
      return Object.fromEntries(Object.values(characters).map((one) => [one.id, one.display_name]));
    });
    const places = [["anna", "center", "50"], ["mira", "right", "82"], ["kai", "left", "18"], ["lena", "center", "50"]];
    const expected: unknown[] = [];
    for (const [character, position, field] of places) {
      await clickTile(page, locale, names[character]);
      expected.push([character, position]);
      await expect.poll(() => shown(page)).toEqual(expected);
      // The panel opens on the new one, with its place in the field.
      await expect(panel).toHaveAttribute("data-character", character);
      await expect(panel.getByLabel(TEXT[locale].place)).toHaveValue(field);
      await expect(page.getByTestId("stage-selected")).toHaveAttribute("data-stage-id", `game.sprite.${character}`);
    }
    await expect.poll(() => centreX(page, "mira")).toBeGreaterThan(0.72);
    await expect.poll(() => centreX(page, "kai")).toBeLessThan(0.28);
    // One Undo per character, the others stay.
    for (let left = places.length - 1; left >= 0; left -= 1) {
      await page.getByTestId("history-undo").click();
      expected.pop();
      await expect.poll(() => shown(page)).toEqual(expected);
      await expect(item(page, places[left][0])).toHaveCount(0);
    }
  });

  test(`another expression changes only the picture (${locale})`, async ({ page }) => {
    await openStage(page, locale);
    await (await store(page)).evaluate((it) => {
      const { sceneId, mutateProject } = it.getState();
      mutateProject((all) => {
        const scene = all.scenes[sceneId];
        return { ...all, scenes: { ...all.scenes, [sceneId]: { ...scene, steps: [
          { type: "show", id: "in-anna", character: "anna", expression: "neutral", position: { x: 0.7, y: 1 }, scale: 1.2 },
          { type: "show", id: "in-mira", character: "mira", expression: "neutral", position: "center" },
          ...scene.steps,
        ] } } };
      });
    });
    await expect(item(page, "anna")).toBeAttached();
    const before = await steps(page);
    const tile = async () => {
      const back = page.getByTestId("stage-back");
      if (await back.isVisible()) await back.click();
      const shelf = page.getByTestId("stage-shelf");
      await shelf.getByRole("radio", { name: TEXT[locale].characters }).click();
      return shelf.locator('[data-shelf-item^="character:"][data-shelf-item*="anna"]:not([data-shelf-item*="neutral"])').first();
    };
    // In the moment that shows her: the same step, under the same others.
    await page.getByTestId("moment-0").click();
    await (await tile()).click();
    await expect.poll(async () => (await steps(page))[0].expression).not.toBe("neutral");
    const { expression } = (await steps(page))[0];
    expect(await steps(page)).toEqual([{ ...before[0], expression }, ...before.slice(1)]);
    await expect(page.getByTestId("stage-selected")).toHaveAttribute("data-stage-id", "game.sprite.anna");
    await page.getByTestId("history-undo").click();
    await expect.poll(() => steps(page)).toEqual(before);

    // In a later moment: a new step with the same place and size.
    await page.getByTestId("moment-1").click();
    await (await tile()).click();
    await expect.poll(async () => (await steps(page)).length).toBe(before.length + 1);
    const added = (await steps(page)).at(-2);
    expect(added).toMatchObject({ type: "show", character: "anna", expression, position: { x: 0.7, y: 1 }, scale: 1.2 });
    expect((await steps(page))[0]).toEqual(before[0]);
  });

  test(`a character picture from a folder takes a free place too (${locale})`, async ({ page }) => {
    await openStage(page, locale);
    const drop = async (target: string, name: string) => {
      const transfer = await page.evaluateHandle((file) => {
        const data = new DataTransfer();
        data.items.add(new File([new Uint8Array(file.bytes)], file.name, { type: "image/png" }));
        return data;
      }, { name, bytes: CHARACTER_BYTES });
      const at = page.getByTestId(target);
      await at.dispatchEvent("dragover", { dataTransfer: transfer });
      await at.dispatchEvent("drop", { dataTransfer: transfer });
    };
    // The Characters shelf has no place to point at, so the free one is taken.
    // On the stage a picture stands where it was let go: native-walk-polish.spec.ts.
    const dropOnShelf = async (name: string) => {
      await page.getByTestId("stage-shelf").getByRole("radio", { name: TEXT[locale].characters }).click();
      await drop("shelf-scroll", name);
    };
    await dropOnShelf("olga_wave.png");
    await expect.poll(() => shown(page)).toEqual([["olga_wave", "center"]]);
    await page.getByTestId("stage-back").click();
    await dropOnShelf("pavel_wave.png");
    await expect.poll(() => shown(page)).toEqual([["olga_wave", "center"], ["pavel_wave", "right"]]);
    await expect(page.getByTestId("stage-inspector")).toHaveAttribute("data-character", "pavel_wave");
    await page.getByTestId("stage-back").click();
    await dropOnShelf("rita_wave.png");
    await expect.poll(async () => (await shown(page)).at(-1)).toEqual(["rita_wave", "left"]);
  });
}

test("a character who came over from the scene before keeps the centre", async ({ page }) => {
  await openStage(page, "en");
  // The start scene leaves Anna in the centre and leads to `next`.
  await (await store(page)).evaluate((it) => {
    const { sceneId, mutateProject, snapshot } = it.getState();
    const { start_scene } = snapshot.project.meta;
    if (start_scene !== sceneId) throw new Error("not the start scene");
    mutateProject((all) => ({
      ...all,
      scenes: {
        ...all.scenes,
        [sceneId]: {
          ...all.scenes[sceneId],
          steps: [
            { type: "show", id: "in-anna", character: "anna", expression: "neutral", position: "center" },
            { type: "line", id: "one", text: "One" },
          ],
          exit: { type: "goto", scene: "next" },
        },
        next: { ...all.scenes[sceneId], id: "next", title: "Next", steps: [{ type: "line", id: "n1", text: "Next" }], exit: { type: "end" } } as Scene,
      },
    }));
    it.getState().selectScene("next");
  });
  await expect(item(page, "anna")).toBeAttached({ timeout: 30_000 });
  const mira = await (await store(page)).evaluate((it) => it.getState().snapshot.project.characters.mira.display_name);
  await clickTile(page, "en", mira);
  await expect.poll(() => shown(page)).toEqual([["mira", "right"]]);
});
