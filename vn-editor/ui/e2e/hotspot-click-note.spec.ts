// #zaukrwkt: a zone clicked «Как видит игрок» only turns visited in the
// preview (#hmr64dus), so the editor says in a note what the game would do.
// The note writes nothing to the project and goes away when the mode ends.
// Each runs in English and Russian.
import { expect, test, type Page } from "@playwright/test";
import { addStep, selectStep } from "./v2";

type Lang = "en" | "ru";
const LANGS: Lang[] = ["en", "ru"];
const OPEN = { en: "Open demo project", ru: "Открыть демо-проект" } as const;
const NOTES = {
  en: { left: "In the game: done, required hotspots left: 1", goto: "In the game: goes to “Talking with Anna”" },
  ru: { left: "В игре: зона пройдена, осталось обязательных: 1", goto: "В игре: переход к «Talking with Anna»" },
} as const;

type Win = { __VN_EDITOR_STORE__: { getState: () => any } };
const ZONES = {
  type: "hotspots",
  complete: "all_required",
  hotspots: [
    { id: "door", area: { kind: "rect", x: 0.2, y: 0.2, w: 0.2, h: 0.4 }, tooltip: "Door", then: { goto: "talk" } },
    { id: "sign", area: { kind: "rect", x: 0.6, y: 0.2, w: 0.2, h: 0.2 }, tooltip: "Sign", required: true, then: "continue" },
    { id: "lamp", area: { kind: "rect", x: 0.6, y: 0.5, w: 0.2, h: 0.2 }, tooltip: "Lamp", required: true, then: "continue" },
  ],
};

const editorState = (page: Page) =>
  page.evaluate(() => {
    const state = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    return { dirty: state.dirty as boolean, canUndo: state.canUndo as boolean, project: JSON.stringify(state.snapshot.project) };
  });

async function savedZonesMoment(page: Page, lang: Lang) {
  await page.goto("/");
  if (lang === "ru") await page.getByTestId("language-switch").selectOption("ru");
  await page.getByRole("button", { name: OPEN[lang] }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await addStep(page, "hotspots");
  await page.evaluate(async (zones) => {
    const store = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    const scene = store.snapshot.project.scenes.rooftop;
    const index = scene.steps.findIndex((step: { type: string }) => step.type === "hotspots");
    store.updateStep("rooftop", index, { ...scene.steps[index], ...zones });
  }, ZONES);
  await expect.poll(async () => JSON.parse((await editorState(page)).project).scenes.rooftop.steps.some((step: { hotspots?: { id: string }[] }) => step.hotspots?.[0]?.id === "door")).toBe(true);
  expect(await page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().save())).toBe(true);
  await expect.poll(async () => (await editorState(page)).dirty).toBe(false);
  await expect(page.getByTestId("preview-frame")).toHaveAttribute("data-still-settled", "1");
}

/** «Как видит игрок» on, and the still with play is on the stage. */
async function asThePlayerSees(page: Page) {
  await page.getByTestId("hotspot-tool-player").click();
  await expect(page.getByTestId("hotspot-tool-player")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("preview-frame")).toHaveAttribute("data-still-settled", "1");
  const player = page.frameLocator('iframe[data-testid="preview-frame"]');
  await expect(player.locator('[data-hotspot="door"]')).toBeVisible();
  return player;
}

for (const lang of LANGS) {
  test(`${lang}: a zone clicked as the player sees it gets a note of what the game would do`, async ({ page }) => {
    await savedZonesMoment(page, lang);
    const before = await editorState(page);
    const note = page.getByTestId("hotspot-click-note");
    const player = await asThePlayerSees(page);
    await expect(note).toHaveCount(0);

    // A required zone, with the lamp still to go.
    await player.locator('[data-hotspot="sign"]').click();
    await expect(note).toHaveText(NOTES[lang].left);
    await expect(note).toHaveAttribute("role", "status");

    // The next click replaces the note.
    await player.locator('[data-hotspot="door"]').click();
    await expect(note).toHaveText(NOTES[lang].goto);
    await expect(note).toHaveCount(1);

    // Leaving the mode removes it, and coming back does not bring it back.
    await page.getByTestId("hotspot-tool-player").click();
    await expect(page.getByTestId("hotspot-tool-player")).toHaveAttribute("aria-pressed", "false");
    await expect(note).toHaveCount(0);
    await asThePlayerSees(page);
    await expect(note).toHaveCount(0);

    // Nothing was written: not dirty, no new Undo, the same project.
    expect(await editorState(page)).toEqual(before);
  });

  test(`${lang}: the note goes when another moment is shown`, async ({ page }) => {
    await savedZonesMoment(page, lang);
    const note = page.getByTestId("hotspot-click-note");
    const player = await asThePlayerSees(page);
    await player.locator('[data-hotspot="door"]').click();
    await expect(note).toHaveText(NOTES[lang].goto);
    // The scene's first step: no zones on the stage any more.
    await selectStep(page, 0);
    await expect(page.getByTestId("hotspot-tool-player")).toHaveCount(0);
    await expect(note).toHaveCount(0);
  });
}
