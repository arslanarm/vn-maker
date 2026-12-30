import { expect, test, type Page } from "@playwright/test";

// A later change of a character keeps their layer, and «Поверх остальных»
// brings them to the front (#xnci4j2b). Mira stands behind Anna.

type Step = { id: string; type: string; character?: string; expression?: string; keep_layer?: boolean };
type Project = { meta: { start_scene: string }; scenes: Record<string, { steps: Step[]; exit: unknown }> };
type EditorState = {
  sceneId: string;
  snapshot: { project: Project };
  setVisualSelectedId(id: string | null): void;
  selectScene(id: string): void;
  mutateProject(change: (project: Project) => Project): void;
  undo(): void;
};
type Host = { __VN_EDITOR_STORE__: { getState(): EditorState } };

const TEXT = {
  en: {
    open: "Open demo project",
    row: "In front of the others",
    hint: "At this moment the character comes to the front and covers the others. When off, they keep their layer.",
    note: "The player templates are older than the editor, so in the preview a character comes to the front when their emotion, place or size changes. Install newer templates: export won't work without them.",
  },
  ru: {
    open: "Открыть демо-проект",
    row: "Поверх остальных",
    hint: "В этот момент персонаж выходит вперёд и закрывает остальных. Если выключено, остаётся в своём слое.",
    note: "Шаблоны плеера старше редактора, поэтому в превью персонаж выходит вперёд, когда меняется эмоция, место или размер. Установите новые шаблоны: без них экспорт не пройдёт.",
  },
} as const;

const show = (id: string, character: string, expression: string, x: number, more: object = {}) =>
  ({ id, type: "show", character, expression, position: { x }, ...more });
const line = (id: string) => ({ id, type: "line", text: id });

async function openWith(page: Page, locale: "en" | "ru", steps: object[]) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
  await page.goto("/");
  await page.getByRole("button", { name: TEXT[locale].open }).click();
  await page.waitForFunction(() => Boolean((window as unknown as Partial<Host>).__VN_EDITOR_STORE__?.getState().sceneId));
  await page.evaluate((own) => {
    const { sceneId, mutateProject } = (window as unknown as Host).__VN_EDITOR_STORE__.getState();
    mutateProject((all) => {
      const scene = all.scenes[sceneId];
      const background = scene.steps.filter((step) => step.type === "background").slice(0, 1);
      return { ...all, scenes: { ...all.scenes, [sceneId]: { ...scene, steps: [...background, ...own] as Step[] } } };
    });
  }, steps);
  await expect(page.locator('[data-stage-mode="live"]')).toBeVisible({ timeout: 15_000 });
}

const steps = (page: Page) =>
  page.evaluate(() => {
    const state = (window as unknown as Host).__VN_EDITOR_STORE__.getState();
    return state.snapshot.project.scenes[state.sceneId].steps;
  });
const shows = async (page: Page) => (await steps(page)).filter((step) => step.type === "show");
const undo = (page: Page) => page.evaluate(() => (window as unknown as Host).__VN_EDITOR_STORE__.getState().undo());

/** Who the player draws, back to front. */
const drawn = (page: Page) =>
  page.frameLocator('iframe[data-testid="preview-frame"]').locator("#still-sprites [data-sprite]")
    .evaluateAll((list) => list.map((node) => (node as HTMLElement).dataset.sprite));

async function select(page: Page, moment: number, character: string) {
  await page.getByTestId(`moment-${moment}`).click();
  await page.evaluate((id) => (window as unknown as Host).__VN_EDITOR_STORE__.getState().setVisualSelectedId(id), `game.sprite.${character}`);
  await expect(page.getByTestId("stage-inspector")).toHaveAttribute("data-character", character);
}

const PAIR = [show("mira1", "mira", "neutral", 0.45), show("anna1", "anna", "neutral", 0.55), line("one"), line("two"), line("three")];

for (const locale of ["en", "ru"] as const) {
  test(`a later expression keeps the layer until «In front of the others» is ticked (${locale})`, async ({ page }) => {
    await openWith(page, locale, PAIR);
    await select(page, 0, "mira");
    // Mira comes in here: a newcomer is always in front, there is no choice.
    await expect(page.getByTestId("stage-in-front")).toHaveCount(0);

    await select(page, 1, "mira");
    const box = page.getByRole("checkbox", { name: TEXT[locale].row });
    await expect(box).not.toBeChecked();
    await page.locator(".stage-faces button").filter({ hasNotText: "neutral" }).first().click();
    await expect.poll(async () => (await shows(page)).at(-1)).toMatchObject({ character: "mira", keep_layer: true });
    await expect.poll(() => drawn(page)).toEqual(["mira", "anna"]);
    await expect(box).not.toBeChecked();

    await box.hover();
    await expect(page.locator(".v2-hint-line")).toContainText(TEXT[locale].hint);
    await box.check();
    await expect.poll(async () => (await shows(page)).at(-1)?.keep_layer).toBeUndefined();
    await expect.poll(() => drawn(page)).toEqual(["anna", "mira"]);

    // One undo step.
    await undo(page);
    await expect(box).not.toBeChecked();
    await expect.poll(() => drawn(page)).toEqual(["mira", "anna"]);
  });
}

test("someone who only stands there comes to the front with a step of the same look, and back", async ({ page }) => {
  await openWith(page, "en", PAIR);
  await select(page, 2, "mira");
  const before = await steps(page);
  const box = page.getByTestId("stage-in-front");
  await box.check();
  await expect.poll(async () => (await steps(page)).length).toBe(before.length + 1);
  const added = (await shows(page)).at(-1)!;
  expect(added).toEqual({ ...before.find((step) => step.id === "mira1"), id: added.id });
  await expect.poll(() => drawn(page)).toEqual(["anna", "mira"]);
  // Still the same moment and character.
  await expect(page.getByTestId("stage-inspector")).toHaveAttribute("data-character", "mira");
  await expect(box).toBeChecked();

  await box.uncheck();
  await expect.poll(() => steps(page)).toEqual(before);
  await expect.poll(() => drawn(page)).toEqual(["mira", "anna"]);
  await expect(box).not.toBeChecked();
  await undo(page);
  await expect(box).toBeChecked();
});

test("a change from before the setting is ticked, and opening it writes nothing", async ({ page }) => {
  await openWith(page, "en", [...PAIR.slice(0, 3), show("old", "mira", "smile", 0.45), line("two")]);
  await select(page, 1, "mira");
  const box = page.getByTestId("stage-in-front");
  await expect(box).toBeChecked();
  await expect.poll(() => drawn(page)).toEqual(["anna", "mira"]);
  expect(JSON.stringify(await steps(page))).not.toContain("keep_layer");
  await box.uncheck();
  await expect.poll(async () => (await shows(page)).at(-1)).toMatchObject({ id: "old", keep_layer: true });
  await expect.poll(() => drawn(page)).toEqual(["mira", "anna"]);
});

test("a character who may come over from an earlier scene has the setting", async ({ page }) => {
  await openWith(page, "en", [...PAIR]);
  const next = await page.evaluate(() => {
    const { sceneId, mutateProject, snapshot, selectScene } = (window as unknown as Host).__VN_EDITOR_STORE__.getState();
    const target = Object.keys(snapshot.project.scenes).find((id) => id !== sceneId)!;
    mutateProject((all) => ({ ...all, scenes: { ...all.scenes,
      [sceneId]: { ...all.scenes[sceneId], exit: { type: "goto", scene: target } },
      [target]: { ...all.scenes[target], steps: [{ id: "a", type: "line" }, { id: "b", type: "line" }].map((step) => ({ ...step, text: step.id })) },
    } }));
    selectScene(target);
    return target;
  });
  await expect.poll(() => page.evaluate(() => (window as unknown as Host).__VN_EDITOR_STORE__.getState().sceneId)).toBe(next);
  await expect.poll(() => drawn(page)).toEqual(["mira", "anna"]);
  await select(page, 0, "mira");
  await expect(page.getByTestId("stage-in-front")).not.toBeChecked();
  await page.locator(".stage-faces button").filter({ hasNotText: "neutral" }).first().click();
  await expect.poll(async () => (await shows(page)).at(-1)).toMatchObject({ character: "mira", keep_layer: true });
  await expect.poll(() => drawn(page)).toEqual(["mira", "anna"]);
});

for (const locale of ["en", "ru"] as const) {
  test(`with older player templates a note says the preview differs, only while it does (${locale})`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("vn-mock-no-sprite-layer", "1"));
    await openWith(page, locale, PAIR);
    const note = page.getByTestId("preview-layers-note");
    await expect.poll(() => drawn(page)).toEqual(["mira", "anna"]);
    await expect(note).toHaveCount(0);

    await select(page, 1, "mira");
    await page.locator(".stage-faces button").filter({ hasNotText: "neutral" }).first().click();
    await expect(note).toHaveText(TEXT[locale].note);
    // A warning in a row of its own: the stage is whole under it, and so is the strip.
    await expect(note).toHaveCSS("background-color", "rgb(43, 35, 20)");
    await expect.poll(async () => {
      const [above, stage, strip] = [await note.boundingBox(), await page.getByTestId("v2-stage").boundingBox(), await page.getByTestId("v2-strip").boundingBox()];
      return above!.y + above!.height <= stage!.y && stage!.y + stage!.height <= strip!.y && strip!.y + strip!.height <= 800;
    }).toBe(true);
    // The player gets a copy without the mark; the project keeps it.
    await expect.poll(() => drawn(page)).toEqual(["anna", "mira"]);
    expect((await shows(page)).at(-1)).toMatchObject({ keep_layer: true });
    await expect(page.getByTestId("preview-error")).toHaveCount(0);

    await undo(page);
    await expect(note).toHaveCount(0);
  });
}
