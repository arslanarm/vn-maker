// Problems and Export warn about an empty scene and about used files with no
// licence; neither blocks the export (#34vvptaa).
import { expect, test, type Page } from "@playwright/test";

const L = {
  en: {
    open: "Open demo project",
    problems: /Problems/,
    exportBtn: "Export",
    empty: "This scene is empty.",
    emptyWhy: 'Scene "Hallway" has no moments — the story ends as soon as it gets here.',
    licence: "Some files in the game have no licence.",
    licenceWhy: /^\d+ files have no author or licence: .+\.$/,
    licenceMore: / and \d+ more\.$/,
    publish: "The game will export, but credit the authors before you publish.",
    reached: "Every scene can be reached.",
    warnings: (n: number) => `${n} warnings`,
    place: /^\d+ files$/,
    chip: /^No licence \(\d+\)$/,
  },
  ru: {
    open: "Открыть демо-проект",
    problems: /Проблемы/,
    exportBtn: "Экспорт",
    empty: "Сцена пустая.",
    emptyWhy: "В сцене «Hallway» нет ни одного момента — история закончится, как только дойдёт сюда.",
    licence: "У некоторых файлов в игре не указана лицензия.",
    licenceWhy: /^У \d+ файл\S* не указаны автор и лицензия: .+\.$/,
    licenceMore: / и ещё \d+\.$/,
    publish: "Игра экспортируется, но перед публикацией укажите авторов.",
    reached: "В каждую сцену можно попасть.",
    warnings: (n: number) => new RegExp(`^${n} предупреждени\\S*$`),
    place: /^\d+ (файл|файла|файлов)$/,
    chip: /^Без лицензии \(\d+\)$/,
  },
} as const;

type Store = { getState: () => any };
const store = (page: Page) => page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState().snapshot);

/** Demo: Hallway loses its moments; one file gets a licence, so the demo's
 * CREDITS.md no longer covers the rest and the used files without one count. */
async function setUp(page: Page, lang: "en" | "ru") {
  await page.addInitScript((value) => localStorage.setItem("vn-editor-locale", value), lang);
  await page.goto("/");
  await page.getByRole("button", { name: L[lang].open }).click();
  await expect.poll(async () => Boolean(await store(page))).toBe(true);
  await page.evaluate(() => {
    const state = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
    state.mutateProject((project: any) => ({
      ...project,
      meta: { ...project.meta, assets: { ...(project.meta.assets ?? {}), "assets/images/bg_rooftop.png": { licence: "cc0" } } },
      scenes: { ...project.scenes, hallway: { ...project.scenes.hallway, steps: [] } },
    }));
  });
  await expect.poll(async () => (await store(page)).issues.filter((i: any) => i.kind === "empty_scene" || i.kind === "asset_missing_licence").length).toBe(2);
}

for (const lang of ["en", "ru"] as const) {
  const l = L[lang];

  test(`empty scene and files without a licence: warnings in Problems and Export, export stays open (${lang})`, async ({ page }) => {
    await setUp(page, lang);
    const issues = (await store(page)).issues;
    const empty = issues.find((i: any) => i.kind === "empty_scene");
    const licence = issues.find((i: any) => i.kind === "asset_missing_licence");
    expect(empty.severity).toBe("warning");
    expect(empty.scene).toBe("hallway");
    expect(licence.severity).toBe("warning");
    expect(Number(licence.params.count)).toBeGreaterThan(3);
    // Only used files: rooftop has its licence, and nothing unused is listed.
    expect(licence.params.assets.split("\n")).not.toContain("assets/images/bg_rooftop.png");

    await page.locator(".rail").getByRole("button", { name: l.problems }).click();
    const emptyCard = page.getByTestId("problem-card").filter({ hasText: l.empty });
    await expect(emptyCard).toHaveCount(1);
    await expect(emptyCard).toHaveClass(/sev-warning/);
    await expect(emptyCard.locator(".v2-problem-why")).toHaveText([l.emptyWhy]);
    const licenceCard = page.getByTestId("problem-card").filter({ hasText: l.licence });
    await expect(licenceCard).toHaveCount(1);
    await expect(licenceCard).toHaveClass(/sev-warning/);
    // About several files: their number, not the first one's name (#vahqgpkx).
    await expect(licenceCard.locator(".v2-problem-place")).toHaveText(l.place);
    await expect(licenceCard.locator(".v2-problem-place")).toContainText(licence.params.count);
    const why = licenceCard.locator(".v2-problem-why");
    await expect(why).toHaveCount(2);
    await expect(why.nth(0)).toHaveText(l.licenceWhy);
    // At most three names, then "and N more".
    await expect(why.nth(0)).toHaveText(l.licenceMore);
    await expect(why.nth(1)).toHaveText(l.publish);

    await page.getByRole("button", { name: l.exportBtn, exact: true }).click();
    const box = page.getByTestId("export-warnings");
    await expect(box.locator("strong")).toHaveText(l.warnings(2));
    await expect(box.getByTestId("export-warning")).toHaveCount(2);
    await expect(box.locator('[data-kind="empty_scene"]')).toContainText(l.emptyWhy);
    await expect(box.locator('[data-kind="asset_missing_licence"]')).toContainText(l.publish);
    // An empty scene still can be reached: the check stays a tick.
    await expect(page.locator(".v2-export-checks li.ok", { hasText: l.reached })).toHaveCount(1);
    await expect(page.getByTestId("export-disabled-reason")).not.toContainText(/Problems|Проблем/);
  });

  test(`files without a licence: Fix opens the Library with "No licence" on and the first file selected (${lang})`, async ({ page }) => {
    await setUp(page, lang);
    const licence = (await store(page)).issues.find((i: any) => i.kind === "asset_missing_licence");
    await page.locator(".rail").getByRole("button", { name: l.problems }).click();
    const card = page.getByTestId("problem-card").filter({ hasText: l.licence });
    await card.getByTestId("problem-action").click();
    const chip = page.getByTestId("library-no-licence");
    await expect(chip).toHaveAttribute("aria-pressed", "true");
    await expect(chip).toHaveText(l.chip);
    await expect(page.locator(`.asset-card[data-asset-path="${licence.params.asset}"]`)).toHaveClass(/active/);
    await expect(page.locator(".asset-card[data-asset-path=\"assets/images/bg_rooftop.png\"]")).toHaveCount(0);
  });

  test(`empty scene: Fix opens that scene (${lang})`, async ({ page }) => {
    await setUp(page, lang);
    await page.locator(".rail").getByRole("button", { name: l.problems }).click();
    await page.getByTestId("problem-card").filter({ hasText: l.empty }).getByTestId("problem-action").click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState().sceneId)).toBe("hallway");
  });
}
