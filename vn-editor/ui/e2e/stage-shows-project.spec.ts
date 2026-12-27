import { expect, test, type Page } from "@playwright/test";
import { everyStep } from "./v2";

// The stage shows the project as it is after adding from the shelf, Undo and
// Redo, without selecting the moment again (#uigudbxq). The mock player, like
// the real one, draws the scene's first step when it is asked for none.

type Step = { id: string; type: string; character?: string; [key: string]: unknown };
type EditorState = {
  sceneId: string;
  visualSelectedId: string | null;
  snapshot: { project: { scenes: Record<string, { steps: Step[]; exit: unknown }>; characters: Record<string, unknown> } };
  api: { previewStill(request: unknown): Promise<unknown> };
  mutateProject(change: (project: EditorState["snapshot"]["project"]) => unknown): void;
};
type EditorWindow = Window & {
  __VN_EDITOR_STORE__: { getState(): EditorState };
  __vnShownLog?: { scene: string; step?: string; exit: boolean }[];
};

const TEXT = {
  en: { open: "Open demo project", undo: "Undo", redo: "Redo" },
  ru: { open: "Открыть демо-проект", undo: "Отменить", redo: "Повторить" },
} as const;

/** The demo's pictures with one scene of these steps and no characters yet. */
async function openScene(page: Page, locale: "en" | "ru", steps: Step[]) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
  await page.goto("/");
  await page.getByRole("button", { name: TEXT[locale].open }).click();
  await page.waitForFunction(() => Boolean((window as unknown as EditorWindow).__VN_EDITOR_STORE__?.getState().sceneId));
  await page.evaluate((list) => {
    const { sceneId, mutateProject } = (window as unknown as EditorWindow).__VN_EDITOR_STORE__.getState();
    mutateProject((project) => ({
      ...project,
      characters: {},
      scenes: Object.fromEntries(Object.entries(project.scenes).map(([id, scene]) =>
        [id, { ...scene, steps: id === sceneId ? list : [], exit: { type: "end" } }])),
    }));
  }, steps);
  await expect(page.getByTestId("story-stage")).toHaveAttribute("data-stage-mode", "live", { timeout: 30_000 });
}

const player = (page: Page) => page.frameLocator('[data-testid="preview-frame"]');
/** Who stands on the stage, in the player's own picture. */
const onStage = (page: Page) =>
  expect.poll(() => player(page).locator("[data-sprite]").evaluateAll((all) => all.map((one) => (one as HTMLElement).dataset.sprite)));
const add = (page: Page, asset: string) => page.locator(`[data-shelf-item="picture:assets/images/${asset}.png"]`).click();
const steps = (page: Page) => page.evaluate(() => {
  const state = (window as unknown as EditorWindow).__VN_EDITOR_STORE__.getState();
  return state.snapshot.project.scenes[state.sceneId].steps;
});
const selected = (page: Page) =>
  expect.poll(() => page.evaluate(() => (window as unknown as EditorWindow).__VN_EDITOR_STORE__.getState().visualSelectedId));

const background: Step = { type: "background", id: "bg", asset: "assets/images/bg_rooftop.png" };
const line = (id: string): Step => ({ type: "line", id, text: id });

/** Every request to the player names a step of the scene, unless the scene is
 * empty (nothing was added yet) or it asks for the choice at its end. */
async function everyRequestHasItsStep(page: Page, emptyBefore: number) {
  const log = await page.evaluate(() => (window as unknown as EditorWindow).__vnShownLog ?? []);
  expect(log.length).toBeGreaterThan(emptyBefore);
  expect(log.slice(emptyBefore).filter((asked) => !asked.step && !asked.exit)).toEqual([]);
}
const asked = (page: Page) => page.evaluate(() => (window as unknown as EditorWindow).__vnShownLog?.length ?? 0);

for (const locale of ["en", "ru"] as const) {
  test(`${locale}: an empty scene shows each thing added, and Undo and Redo`, async ({ page }) => {
    const button = (name: string) => page.getByRole("button", { name, exact: true }).first();
    await openScene(page, locale, []);
    await add(page, "bg_rooftop");
    await expect.poll(async () => (await steps(page)).length).toBe(1);
    await expect(page.locator("[data-still-settled='1']")).toBeAttached();
    const before = await asked(page);

    await add(page, "mira_neutral");
    await onStage(page).toEqual(["mira"]);
    await selected(page).toBe("game.sprite.mira");
    await expect(page.locator('[data-stage-item="game.sprite.mira"]')).toHaveAttribute("aria-pressed", "true");

    await page.getByTestId("stage-back").click();
    await add(page, "anna_neutral");
    await onStage(page).toEqual(["mira", "anna"]);
    await selected(page).toBe("game.sprite.anna");
    expect((await steps(page)).map((step) => step.character ?? step.type)).toEqual(["background", "mira", "anna"]);

    await button(TEXT[locale].undo).click();
    await onStage(page).toEqual(["mira"]);
    await button(TEXT[locale].undo).click();
    await onStage(page).toEqual([]);
    await button(TEXT[locale].redo).click();
    await onStage(page).toEqual(["mira"]);
    await button(TEXT[locale].redo).click();
    await onStage(page).toEqual(["mira", "anna"]);
    await everyRequestHasItsStep(page, before);
  });
}

test("a moment with a line: the character shows at once, also from an earlier step of it", async ({ page }) => {
  await openScene(page, "en", [background, line("one"), line("two")]);
  await page.getByTestId("moment-0").click();
  await add(page, "mira_neutral");
  await onStage(page).toEqual(["mira"]);
  await selected(page).toBe("game.sprite.mira");

  await everyStep(page);
  await page.getByTestId("strip-step-0").click();
  await onStage(page).toEqual([]);
  await page.getByTestId("stage-back").click();
  await add(page, "anna_neutral");
  await onStage(page).toEqual(["mira", "anna"]);
  await selected(page).toBe("game.sprite.anna");
  expect((await steps(page)).map((step) => step.character ?? step.id)).toEqual(["bg", "mira", "anna", "one", "two"]);
});

test("steps removed from elsewhere: the stage shows a step that is left", async ({ page }) => {
  await openScene(page, "en", [background, line("one"), line("two")]);
  await page.getByTestId("moment-1").click();
  await expect(player(page).locator('[data-source="two"]')).toBeAttached();
  const before = await asked(page);
  await page.evaluate(() => {
    const { sceneId, mutateProject } = (window as unknown as EditorWindow).__VN_EDITOR_STORE__.getState();
    mutateProject((project) => ({
      ...project,
      scenes: { ...project.scenes, [sceneId]: { ...project.scenes[sceneId], steps: project.scenes[sceneId].steps.slice(0, 2) } },
    }));
  });
  await expect(player(page).locator('[data-source="one"]')).toBeAttached();
  await expect(page.getByTestId("moment-0")).toHaveClass(/active/);
  await everyRequestHasItsStep(page, before);
});

test("a change whose preview was still loading is not lost when another step is chosen", async ({ page }) => {
  await openScene(page, "en", [background, line("one"), line("two")]);
  await page.getByTestId("moment-0").click();
  // A new asset makes the editor load a new player; hold that load.
  await page.evaluate(async () => {
    const state = (window as unknown as EditorWindow).__VN_EDITOR_STORE__.getState() as EditorState & {
      api: { assetsImport(request: unknown): Promise<unknown> }; refreshAssets(): Promise<void>;
    };
    const load = state.api.previewStill.bind(state.api);
    const held = window as unknown as { __held: number; __release: () => void };
    held.__held = 0;
    const gate = new Promise<void>((resolve) => { held.__release = resolve; });
    state.api.previewStill = async (request) => { held.__held += 1; if (held.__held === 1) await gate; return load(request); };
    await state.api.assetsImport({ kind: "image", sources: [{ kind: "bytes", name: "new.png", bytes: [137, 80, 78, 71] }] });
    await state.refreshAssets();
    state.mutateProject((project) => {
      const scene = project.scenes[state.sceneId];
      return { ...project, scenes: { ...project.scenes, [state.sceneId]: { ...scene, steps: scene.steps.map((step) => (step.id === "two" ? { ...step, text: "changed" } : step)) } } };
    });
  });
  const held = () => page.evaluate(() => (window as unknown as { __held: number }).__held);
  await expect.poll(held).toBe(1);
  await page.getByTestId("moment-1").click();
  // The first load was given up, so the change has to be sent again.
  await expect.poll(held).toBe(2);
  await page.evaluate(() => (window as unknown as { __release: () => void }).__release());
  await expect(player(page).locator('[data-source="changed"]')).toBeAttached();
});
