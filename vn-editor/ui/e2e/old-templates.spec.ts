import { expect, test, type Page } from "@playwright/test";

// Player templates older than the editor: the preview goes without the theme
// fields they don't know, and an amber row says which settings are not shown
// (#pxxarb8x). The mock's player refuses such a field like the real one.

type Theme = Record<string, any>;
type Project = { scenes: Record<string, { steps: { id: string; type: string; keep_layer?: boolean }[] }> };
type State = {
  sceneId: string;
  snapshot: { theme: Theme; project: Project };
  updateTheme(theme: Theme): void;
  mutateProject(change: (project: Project) => Project): void;
};
type Host = { __VN_EDITOR_STORE__: { getState(): State } };

const TEXT = {
  en: {
    open: "Open demo project",
    screens: "Screens",
    scenes: "Scenes",
    theme: (settings: string) => `The player templates are older than the editor, so the preview doesn't show these style settings: ${settings}.`,
    both: (settings: string) => `The player templates are older than the editor, so in the preview a character comes to the front when their emotion, place or size changes, and these style settings don't show: ${settings}.`,
    install: "Install newer templates: export won't work without them.",
    slot: "empty slot label",
    four: "title screen line, button sounds, quick menu tooltips and 1 more",
  },
  ru: {
    open: "Открыть демо-проект",
    screens: "Экраны",
    scenes: "Сцены",
    theme: (settings: string) => `Шаблоны плеера старше редактора, поэтому превью не показывает эти настройки оформления: ${settings}.`,
    both: (settings: string) => `Шаблоны плеера старше редактора, поэтому в превью персонаж выходит вперёд, когда меняется эмоция, место или размер, а эти настройки оформления не видны: ${settings}.`,
    install: "Установите новые шаблоны: без них экспорт не пройдёт.",
    slot: "подпись пустого слота",
    four: "линия на титульном экране, звуки кнопок, подсказки быстрого меню и ещё 1",
  },
} as const;

const ALL = "player_fonts,placement,caption_styling,hotspot_styling,credits_styling,drawn_details,credits_autoscroll,title_divider,control_sounds,quick_tooltip_strings,asset_credits_screen,empty_slot_align,text_colors,save_back_button,menu_line_color,choice_hint,quick_word_margin,choice_last_line";

async function open(page: Page, locale: "en" | "ru", gates: string) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(([lang, old]) => {
    localStorage.setItem("vn-editor-locale", lang);
    if (!sessionStorage.getItem("started")) localStorage.setItem("vn-mock-old-gates", old);
    sessionStorage.setItem("started", "1");
    // Every error the players tell the editor of.
    const told = ((window as unknown as { __told: string[] }).__told = []) as string[];
    window.addEventListener("message", (event) => {
      if (event.data?.type === "vn-preview-error") told.push(event.data.message);
    });
  }, [locale, gates]);
  await page.goto("/");
  await page.getByRole("button", { name: TEXT[locale].open }).click();
  await page.waitForFunction(() => Boolean((window as unknown as Partial<Host>).__VN_EDITOR_STORE__?.getState().sceneId));
  await expect(page.locator('[data-stage-mode="live"]')).toBeVisible({ timeout: 15_000 });
}

/** Merge into the theme the way a form does. */
const edit = (page: Page, patch: Theme) =>
  page.evaluate((patch) => {
    const merge = (base: any, over: any): any =>
      over && typeof over === "object" && !Array.isArray(over)
        ? Object.fromEntries([...new Set([...Object.keys(base ?? {}), ...Object.keys(over)])].map((key) => [key, key in over ? merge(base?.[key], over[key]) : base[key]]))
        : over;
    const { snapshot, updateTheme } = (window as unknown as Host).__VN_EDITOR_STORE__.getState();
    updateTheme(merge(snapshot.theme, patch));
  }, patch);
const theme = (page: Page) => page.evaluate(() => (window as unknown as Host).__VN_EDITOR_STORE__.getState().snapshot.theme);
const told = (page: Page) => page.evaluate(() => (window as unknown as { __told: string[] }).__told);
const refusedStills = (page: Page) =>
  page.evaluate(() => ((window as unknown as { __vnStillLog?: { error?: string }[] }).__vnStillLog ?? []).filter((entry) => entry.error).length);

const note = (page: Page) => page.getByTestId("old-templates-note");
const stage = (page: Page) => page.getByTestId("preview-frame");
const settled = (page: Page) => expect(stage(page)).toHaveAttribute("data-still-settled", "1");
const screen = (page: Page) => page.locator('iframe[title="player-preview"]');

for (const locale of ["en", "ru"] as const) {
  test(`older templates: the preview works and one row names the settings it doesn't show (${locale})`, async ({ page }) => {
    const text = TEXT[locale];
    await open(page, locale, ALL.split(",").slice(7).join(","));
    // Opened: the fields have their default values, so nothing differs.
    await settled(page);
    await expect(note(page)).toHaveCount(0);

    // An edit of the look goes to the same player in place.
    const before = await stage(page).getAttribute("src");
    await edit(page, { save_slots: { empty_align: "left" } });
    await expect(note(page)).toHaveText(`${text.theme(text.slot)} ${text.install}`);
    await settled(page);
    await edit(page, { dialogue: { box: { color: "#123456" } } });
    await settled(page);
    expect(await stage(page).getAttribute("src")).toBe(before);

    await edit(page, { title: { divider: { color: "#123456" } }, menus: { control_sounds: true }, strings: { quick: { back_tooltip: "?" } } });
    await expect(note(page)).toHaveText(`${text.theme(text.four)} ${text.install}`);
    await settled(page);

    // Together with the layers there is still one row, whole above the stage.
    await page.evaluate(() => localStorage.setItem("vn-mock-no-sprite-layer", "1"));
    await page.evaluate(() => {
      const { sceneId, mutateProject } = (window as unknown as Host).__VN_EDITOR_STORE__.getState();
      mutateProject((all) => {
        const scene = all.scenes[sceneId];
        const step = { id: "again", type: "show", character: "anna", expression: "neutral", position: { x: 0.4 }, keep_layer: true };
        const line = { id: "said", type: "line", text: "said" };
        return { ...all, scenes: { ...all.scenes, [sceneId]: { ...scene, steps: [...scene.steps.filter((one) => one.type === "background").slice(0, 1), { ...step, id: "first", keep_layer: undefined }, { ...line, id: "one" }, step, line] } } };
      });
    });
    await page.getByRole("button", { name: text.screens, exact: true }).click();
    const both = `${text.both(text.four)} ${text.install}`;
    await expect(screen(page)).toHaveAttribute("data-preview-ready", "1");
    await expect(note(page)).toHaveText(both);
    await expect(note(page)).toHaveCSS("background-color", "rgb(43, 35, 20)");

    // Screens: an edit, another screen (a new page) and the cards.
    await edit(page, { title: { background_color: "#224466" } });
    await expect(screen(page)).toHaveAttribute("data-preview-ready", "1");
    await page.getByTestId("strip-card-help").click();
    await expect(screen(page)).toHaveAttribute("data-preview-screen", "help");
    await expect(screen(page)).toHaveAttribute("data-preview-ready", "1");
    await expect(page.getByTestId("strip-card-title").locator('.v2-screen-thumb[data-still="1"]')).toHaveCount(1);
    await expect(note(page)).toHaveText(both);

    await page.getByRole("button", { name: text.scenes, exact: true }).click();
    await settled(page);
    await expect(note(page)).toHaveText(both);
    const [above, below] = [await note(page).boundingBox(), await page.getByTestId("v2-stage").boundingBox()];
    expect(above!.y + above!.height).toBeLessThanOrEqual(below!.y);

    // Nothing was refused on the way, and the project has all of it.
    expect(await told(page)).toEqual([]);
    expect(await refusedStills(page)).toBe(0);
    await expect(page.getByTestId("preview-error")).toHaveCount(0);
    expect(await theme(page)).toMatchObject({ save_slots: { empty_align: "left" }, menus: { control_sounds: true }, title: { divider: { color: "#123456" } } });

    // New templates: the next page has them, and the row is gone.
    await page.evaluate(() => {
      localStorage.removeItem("vn-mock-old-gates");
      localStorage.removeItem("vn-mock-no-sprite-layer");
    });
    await page.getByRole("button", { name: text.screens, exact: true }).click();
    await expect(screen(page)).toHaveAttribute("data-preview-ready", "1");
    await expect(note(page)).toHaveCount(0);
  });
}

test("a style tried on goes to an older player without what it can't read", async ({ page }) => {
  await open(page, "en", ALL);
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await expect(screen(page)).toHaveAttribute("data-preview-ready", "1");
  await page.getByRole("button", { name: "Styles", exact: true }).click();
  const card = page.locator('[data-testid^="style-card-"]').first();
  const before = Number(await screen(page).getAttribute("data-preview-swaps"));
  await card.hover();
  await expect.poll(async () => Number(await screen(page).getAttribute("data-preview-swaps"))).toBeGreaterThan(before);
  await expect.poll(() => page.evaluate(() => ((window as unknown as { __vnStillLog?: unknown[] }).__vnStillLog ?? []).length)).toBeGreaterThan(0);
  expect(await told(page)).toEqual([]);
  expect(await refusedStills(page)).toBe(0);
});

test("a field no player knows is still an error with older templates", async ({ page }) => {
  await open(page, "en", ALL);
  await edit(page, { save_slots: { empty_alin: "left" } });
  await expect(page.getByTestId("preview-error")).toBeVisible();
});
