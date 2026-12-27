import { expect, test, type Page } from "@playwright/test";
import { everyStep, panel } from "./v2";

// Fixes found while writing the author guides (#saacb2uc): one word per thing in
// ru, old words still found, the every-scene panel header, the strip title.

const TEXT = {
  en: {
    open: "Open demo project",
    screens: "Screens",
    hotspots: "Hotspots",
    caption: "Caption",
    group: "Hotspots & captions",
    oldWords: ["hotspot", "caption"],
    speed: "speed",
  },
  ru: {
    open: "Открыть демо-проект",
    screens: "Экраны",
    hotspots: "Активные зоны",
    caption: "Субтитр",
    group: "Активные зоны и субтитры",
    oldWords: ["точки", "горячие зоны", "надпись", "активные зоны", "субтитр"],
    speed: "скорость",
  },
} as const;

type Store = { getState(): { setVisualSelectedId(id: string | null): void; snapshot: { theme: any } } };

async function openDemo(page: Page, locale: "en" | "ru") {
  await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
  await page.goto("/");
  await page.getByRole("button", { name: TEXT[locale].open }).click();
  await expect(page.getByTestId("moment-strip")).toBeVisible();
}

const box = async (page: Page, selector: string) => {
  const found = await page.locator(selector).first().boundingBox();
  expect(found, selector).not.toBeNull();
  return found!;
};

for (const locale of ["en", "ru"] as const) {
  const text = TEXT[locale];

  test(`hotspots and captions have one name each, in the moment menu and the step list (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    // "+ New moment" at the end of the strip.
    await page.getByTestId("moment-add-3").click();
    await expect(page.getByTestId("moment-add-menu")).toBeVisible();
    await expect(page.getByTestId("moment-add-type-hotspots")).toHaveText(text.hotspots);
    await expect(page.getByTestId("moment-add-type-caption")).toHaveText(text.caption);
    await page.getByTestId("moment-add-type-hotspots").click();
    await page.getByTestId("strip-mode-toggle").click();
    await expect(page.getByTestId("strip-steps").getByRole("button", { name: new RegExp(`: ${text.hotspots} · `) })).toHaveCount(1);
  });

  // Replaces the old-forms "Advanced editors group is named in full" check:
  // v2 has no such group; the hotspot settings live in All settings, whose
  // heading, scope note and part names must not be cut at 1280.
  test(`All settings for hotspots is labelled in full at 1280 (${locale})`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openDemo(page, locale);
    await page.getByRole("button", { name: text.screens, exact: true }).click();
    await page.getByTestId("strip-card-game").click();
    await page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState().setVisualSelectedId("game.hotspots.overlay"));
    await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", "game.hotspots.overlay");
    await page.getByTestId("open-all-settings").click();
    const all = page.getByTestId("v2-all-settings");
    await expect(all).toBeVisible();
    const labels = all.locator(".v2-panel-head h3, .v2-scope-note, h4.v2-all-part, .v2-row-label > span");
    await expect(labels.first()).toBeVisible();
    expect(await labels.count()).toBeGreaterThan(2);
    const cut = await labels.evaluateAll((nodes) =>
      nodes.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent),
    );
    expect(cut).toEqual([]);
  });

  test(`All settings finds hotspots and captions by old and new words, and the credits switch by speed (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    await page.getByRole("button", { name: text.screens, exact: true }).click();
    await page.getByTestId("open-all-settings").click();
    const search = page.getByTestId("all-settings-search");
    const all = page.getByTestId("v2-all-settings");
    for (const word of text.oldWords) {
      await search.fill(word);
      const wanted = /caption|надпись|субтитр/.test(word) ? "captions." : "hotspots.";
      await expect(all.locator(`[data-testid^="all-setting-${wanted}"]`).first(), word).toBeVisible();
    }
    // The credits switch is found by "speed" even while it is off.
    await search.fill(text.speed);
    await expect(all.getByTestId("all-setting-extras.credits.auto_scroll")).toBeVisible();
  });

  test(`the every-scene panel header keeps 10 px edges, 34 px height and a 26 px Back button (${locale})`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openDemo(page, locale);
    for (const owner of ["game.dialogue.box", "game.quick.inline"]) {
      await page.evaluate((id) => (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState().setVisualSelectedId(id), owner);
      const head = page.locator(".stage-theme > .stage-panel-head");
      await expect(head, owner).toBeVisible();
      const h = await box(page, ".stage-theme > .stage-panel-head");
      const title = await box(page, ".stage-theme > .stage-panel-head h2");
      const back = await box(page, '.stage-theme > .stage-panel-head [data-testid="stage-back"]');
      expect(Math.round(h.height), owner).toBe(34);
      expect(Math.round(title.x - h.x), owner).toBe(10);
      expect(Math.round(h.x + h.width - (back.x + back.width)), owner).toBe(10);
      expect(Math.round(back.height), owner).toBe(26);
      // Vertically centred.
      expect(Math.abs(back.y + back.height / 2 - (h.y + h.height / 2)), owner).toBeLessThanOrEqual(1);
    }
  });
}

for (const locale of ["en", "ru"] as const) {
  test(`Play plays the unsaved changes and never saves them (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    // An unsaved change, and a spy on what Play sends and whether anything saves.
    await page.evaluate(() => {
      const state = (window as any).__VN_EDITOR_STORE__.getState();
      const api = state.api;
      (window as any).__played = [];
      (window as any).__saves = 0;
      const previewStart = api.previewStart.bind(api);
      api.previewStart = (req: { project_json?: string }) => {
        (window as any).__played.push(JSON.parse(req.project_json ?? "null")?.scenes?.[state.sceneId]?.title);
        return previewStart(req);
      };
      for (const name of ["projectSave"]) {
        if (typeof api[name] === "function") {
          const original = api[name].bind(api);
          api[name] = (...args: unknown[]) => { (window as any).__saves += 1; return original(...args); };
        }
      }
      state.mutateProject((project: any) => ({
        ...project,
        scenes: { ...project.scenes, [state.sceneId]: { ...project.scenes[state.sceneId], title: "Unsaved roof" } },
      }));
    });
    await expect.poll(() => page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().dirty)).toBe(true);
    await page.getByRole("button", { name: locale === "ru" ? /^Играть отсюда/ : /^Play from here/ }).click();
    await expect.poll(() => page.evaluate(() => (window as any).__played)).toEqual(["Unsaved roof"]);
    expect(await page.evaluate(() => (window as any).__saves)).toBe(0);
    expect(await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().dirty)).toBe(true);
  });
}

for (const width of [1920, 1280]) {
  test(`the strip title starts where the moment cards start (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 1920 ? 1080 : 800 });
    await openDemo(page, "en");
    const title = await box(page, ".step-preview-head strong");
    const card = await box(page, '[data-testid="moment-0"]');
    expect(Math.abs(title.x - card.x)).toBeLessThanOrEqual(1);
  });
}

const RED = "rgb(255, 117, 102)"; // --v2-bad
const INK = "rgb(240, 239, 236)"; // --v2-ink
const RED_FILL = "rgb(74, 33, 29)"; // --v2-bad-bg
const look = (locator: import("@playwright/test").Locator) =>
  locator.evaluate((node) => {
    const css = getComputedStyle(node);
    return { color: css.color, border: css.borderTopColor, background: css.backgroundColor };
  });

for (const locale of ["en", "ru"] as const) {
  test(`deletes without Undo are red at rest; undoable ×s only when pointed at (${locale})`, async ({ page }) => {
    const ru = locale === "ru";
    await openDemo(page, locale);

    // An undoable delete in a panel: the step's Delete. Neutral at rest, red text when pointed at, no fill.
    await everyStep(page);
    await page.getByTestId("strip-step-2").click();
    const cross = panel(page).getByTestId("stage-delete-step");
    await cross.scrollIntoViewIfNeeded();
    const rest = await look(cross);
    expect(rest.color).toBe(INK);
    await cross.hover();
    await expect.poll(async () => (await look(cross)).color).toBe(RED);
    expect((await look(cross)).background).toBe(rest.background);

    // A delete without Undo: the Library's Delete, then "Delete anyway" for a used picture.
    await page.locator(".rail").getByRole("button", { name: ru ? "Библиотека" : "Library", exact: true }).click();
    await page.getByRole("button", { name: ru ? "Фоны" : "Backgrounds", exact: true }).click();
    await page.getByRole("button", { name: /^bg rooftop/ }).click();
    const detail = page.getByTestId("library-detail");
    const remove = detail.getByRole("button", { name: ru ? "Удалить" : "Delete", exact: true });
    expect(await look(remove)).toMatchObject({ color: RED, border: RED });
    await remove.click();
    const anyway = detail.getByRole("button", { name: ru ? "Всё равно удалить" : "Delete anyway", exact: true });
    await expect(anyway).toBeVisible();
    await page.mouse.move(0, 0);
    expect(await look(anyway)).toMatchObject({ color: RED, border: RED });
    await anyway.hover();
    await expect.poll(async () => (await look(anyway)).background).toBe(RED_FILL);
  });
}

for (const locale of ["en", "ru"] as const) {
  test(`Play starts at the selected moment; the first moment and the Map start the scene (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    const play = page.getByRole("button", { name: locale === "ru" ? /^Играть отсюда/ : /^Play from here/ });
    const url = () => page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().preview?.url ?? "");
    const close = () => page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().closePreview());
    // Moment 2 starts at its first step: the one after the first line.
    const expected = await page.evaluate(() => {
      const state = (window as any).__VN_EDITOR_STORE__.getState();
      const steps = state.snapshot.project.scenes[state.sceneId].steps as Array<{ id: string; type: string }>;
      const firstWait = steps.findIndex((step) => ["line", "choice", "hotspots"].includes(step.type));
      return steps[firstWait + 1].id;
    });
    const ru = locale === "ru";
    await page.getByTestId("moment-1").click();
    // The label and tooltip say where Play starts: the scene and the moment.
    const at2 = ru ? "Играть отсюда: Rooftop, момент 2" : "Play from here: Rooftop, moment 2";
    await expect(play).toHaveAttribute("aria-label", at2);
    await expect(play).toHaveAttribute("title", at2);
    await play.click();
    await expect.poll(url).toContain(`&step=${encodeURIComponent(expected)}`);
    await close();

    await page.getByTestId("moment-0").click();
    await expect(play).toHaveAttribute("aria-label", ru ? "Играть отсюда: Rooftop, момент 1" : "Play from here: Rooftop, moment 1");
    await play.click();
    await expect.poll(url).toContain("scene=");
    expect(await url()).not.toContain("step=");
    await close();

    // Elsewhere the selected moment isn't on screen, so Play starts the scene.
    await page.getByTestId("moment-1").click();
    await page.locator(".rail").getByRole("button", { name: locale === "ru" ? "Карта" : "Map", exact: true }).click();
    await expect(play).toHaveAttribute("aria-label", ru ? "Играть отсюда: Rooftop" : "Play from here: Rooftop");
    await play.click();
    await expect.poll(url).toContain("scene=");
    expect(await url()).not.toContain("step=");
  });
}
