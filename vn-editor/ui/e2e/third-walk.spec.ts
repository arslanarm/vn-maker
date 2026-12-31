/** What the third artist walk stumbled over (#8w93cge4, findings of #y8vzu4hb). */
import { expect, test, type Locator, type Page } from "./test";

type Lang = "en" | "ru";
async function openDemo(page: Page, locale: Lang = "en") {
  await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
  await page.goto("/");
  await page.getByRole("button", { name: locale === "ru" ? "Открыть демо-проект" : "Open demo project" }).click();
  await page.waitForFunction(() => Boolean((window as any).__VN_EDITOR_STORE__?.getState().sceneId));
}
const store = (page: Page, read: string) =>
  page.evaluate((code) => new Function("s", `return ${code}`)((window as any).__VN_EDITOR_STORE__.getState()), read);
const settled = (page: Page) => expect(page.locator('iframe[data-testid="preview-frame"]')).toHaveAttribute("data-still-settled", "1");

for (const [locale, words] of [
  ["en", { moment: "New moment", hint: "Choose which scene this goes to.", pick: "Choose a scene" }],
  ["ru", { moment: "Новый момент", hint: "Выберите, в какую сцену ведёт переход.", pick: "Выберите сцену" }],
] as const) {
  test(`${locale}: a new jump goes nowhere until its scene is chosen (15)`, async ({ page }) => {
    await openDemo(page, locale);
    await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().mutateProject((project: any) => ({
      ...project,
      scenes: { ...project.scenes, rooftop: { ...project.scenes.rooftop, steps: [{ type: "line", id: "l1", text: "First" }], exit: { type: "end" } } },
    })));
    await page.getByTestId("moment-strip").getByRole("button", { name: words.moment }).click();
    await page.getByTestId("moment-add-type-jump").click();
    await expect.poll(() => store(page, "s.snapshot.project.scenes.rooftop.steps[1].to")).toBe("");
    const target = page.locator('select[data-issue-field="to"]');
    await expect(target).toHaveClass(/unfilled/);
    await expect(target.locator("option:checked")).toHaveText(words.pick);
    await expect(page.getByTestId("jump-scene-hint")).toHaveText(words.hint);
    await expect(page.getByTestId("moment-gone-way")).toHaveText(words.pick);
    // The preview goes past it; Problems says what to do, and a click opens it.
    await settled(page);
    await expect(page.getByTestId("preview-error")).toHaveCount(0);
    await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().setTab("problems"));
    const problem = page.getByTestId("issue-main").filter({ hasText: words.hint });
    await expect(problem).toContainText(locale === "ru" ? "момент 2" : "moment 2");
    await problem.click();
    await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().setTab("scenes"));
    await expect(target).toBeVisible();
    await target.selectOption("talk");
    await expect(page.getByTestId("jump-scene-hint")).toHaveCount(0);
    await expect(target).not.toHaveClass(/unfilled/);
    await expect(page.getByTestId("moment-next-talk")).toBeVisible();
  });
}

const act = (page: Page, code: string) =>
  page.evaluate((body) => new Function("s", body)((window as any).__VN_EDITOR_STORE__.getState()), code);
const screens = async (page: Page, locale: Lang) => {
  await page.getByRole("button", { name: locale === "ru" ? "Экраны" : "Screens", exact: true }).click();
  await page.getByRole("button", { name: locale === "ru" ? "Стили" : "Styles", exact: true }).click();
};

for (const [locale, words] of [
  ["en", { plain: "Active style: Default look", custom: "Custom", create: "Create a new project…", music: "Nothing here yet. Press Import or drop files here.", pictures: "Nothing here yet. Press Import or drop files here." }],
  ["ru", { plain: "Активный стиль: Обычный вид", custom: "Свой", create: "Создать новый проект…", music: "Здесь пока пусто. Нажмите «Импорт» или перетащите файлы сюда.", pictures: "Здесь пока пусто. Нажмите «Импорт» или перетащите файлы сюда." }],
] as const) {
  test(`${locale}: an untouched look is the default one until the first edit, and again after a reset (10)`, async ({ page }) => {
    await openDemo(page, locale);
    await act(page, "s.updateTheme(null)");
    await screens(page, locale);
    const active = page.getByTestId("style-active");
    await expect(active).toHaveText(words.plain);
    await act(page, "s.updateTheme({ theme_version: 1, dialogue: { text: { color: '#112233' } } })");
    await expect(active).toHaveText(words.custom);
    await page.getByRole("button", { name: locale === "ru" ? "Дизайн" : "Design", exact: true }).click();
    await page.getByTestId("open-all-settings").click();
    await page.getByTestId("reset-all-theme").click();
    await page.getByTestId("confirm-accept").click();
    await page.getByTestId("close-all-settings").click();
    await page.getByRole("button", { name: locale === "ru" ? "Стили" : "Styles", exact: true }).click();
    await expect(active).toHaveText(words.plain);
  });

  test(`${locale}: an empty shelf says how to add files (15)`, async ({ page }) => {
    await openDemo(page, locale);
    await page.evaluate(() => {
      const store = (window as any).__VN_EDITOR_STORE__;
      store.setState({ snapshot: { ...store.getState().snapshot, assets: [] } });
    });
    if (await page.getByTestId("stage-back").isVisible()) await page.getByTestId("stage-back").click();
    const shelf = page.getByTestId("stage-shelf");
    await expect(shelf.getByTestId("shelf-empty")).toHaveText(words.pictures);
    await expect(shelf.getByTestId("shelf-hint")).toHaveCount(0);
    await shelf.getByRole("radio", { name: locale === "ru" ? "Звук" : "Sound" }).click();
    await expect(shelf.getByTestId("shelf-empty")).toHaveText(words.music);
    await expect(shelf.getByTestId("shelf-hint")).toHaveCount(0);
  });
}

for (const version of ["", ".2"]) test(`ru: a style of one's own that is an earlier version (paper${version}) offers the new one beside its name (8)`, async ({ page }) => {
  const { readFileSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  const old = JSON.parse(readFileSync(fileURLToPath(new URL(`../../../presets/previous/paper${version}.vnstyle.json`, import.meta.url)), "utf8"));
  await openDemo(page, "ru");
  await page.evaluate((preset) => (window as any).__VN_EDITOR_STORE__.getState().api.myStylesSave(JSON.stringify(preset)), { ...old, id: "my_paper", name: "Paper" });
  await screens(page, "ru");
  await page.locator('[data-style-id="my_paper"] .style-card-main').click();
  await page.getByTestId("style-tryon-bar").getByRole("button", { name: "Взять этот стиль" }).click();
  await expect(page.getByTestId("style-active")).toHaveText("Активный стиль: Paper");
  await expect(page.getByTestId("style-new-version-out")).toContainText("Есть новая версия стиля «Бумага»");
  const [name, out] = [(await page.getByTestId("style-active").boundingBox())!, (await page.getByTestId("style-new-version-out").boundingBox())!];
  expect(out.y).toBeGreaterThanOrEqual(name.y + name.height);
  await expect(page.getByRole("button", { name: "Взять новую версию стиля" })).toBeVisible();
});

test("the list of scenes keeps its order: a new scene is last, a new target moves nothing (15)", async ({ page }) => {
  await openDemo(page);
  const listed = () => page.locator(".v2-scene-switch select option").evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value));
  const before = await listed();
  await act(page, "s.addScene()");
  const added = await store(page, "s.sceneId");
  expect(await listed()).toEqual([...before, added]);
  await act(page, `s.mutateProject((project) => ({ ...project, scenes: { ...project.scenes, rooftop: { ...project.scenes.rooftop, exit: { type: "goto", scene: ${JSON.stringify(added)} } } } })); s.setStartScene(${JSON.stringify(before.at(-1))})`);
  expect(await listed()).toEqual([...before, added]);
  await act(page, "s.undo(); s.undo(); s.undo()");
  expect(await listed()).toEqual(before);
});

test("ru: a music step without a file says it stops the music (15)", async ({ page }) => {
  await openDemo(page, "ru");
  await act(page, `s.mutateProject((project) => ({ ...project, scenes: { ...project.scenes, rooftop: { ...project.scenes.rooftop, steps: [{ type: "music", id: "m", asset: null, loop: true }, { type: "line", id: "l", text: "Слова" }] } } }))`);
  await page.getByTestId("strip-mode-toggle").click();
  await page.getByTestId("strip-step-0").click();
  await expect(page.getByTestId("stage-inspector").locator('[data-issue-field="asset"] .asset-name')).toHaveText("остановить");
});

test("a colour's code can be typed; a wrong one is not taken (15)", async ({ page }) => {
  await openDemo(page);
  await expect(page.getByTestId("story-stage")).toHaveAttribute("data-stage-mode", "live", { timeout: 30_000 });
  await page.locator('[data-stage-item="game.dialogue.box"]').focus();
  const code = page.locator(".v2-panel .stage-theme .v2-hex").first();
  const colour = () => store(page, "s.snapshot.theme?.dialogue?.box?.color ?? null");
  const first = await colour();
  const shown = await code.inputValue();
  await code.fill("red-ish");
  await code.press("Enter");
  await expect(code).toHaveValue(shown);
  expect(await colour()).toBe(first);
  await code.fill("abc");
  await code.press("Escape");
  await expect(code).toHaveValue(shown);
  await code.fill("a1b2c3");
  await code.press("Enter");
  await expect(code).toHaveValue("#A1B2C3");
  expect(await colour()).toBe("#a1b2c3");
});

test("ru: letters without a colour of their own show the look's and say so (15)", async ({ page }) => {
  await openDemo(page, "ru");
  await act(page, "s.updateTheme({ ...s.snapshot.theme, dialogue: { ...s.snapshot.theme?.dialogue, text: { ...s.snapshot.theme?.dialogue?.text, color: '#fbe8d0' } } })");
  await page.getByTestId("moment-0").click();
  await expect(page.getByTestId("story-stage")).toHaveAttribute("data-stage-mode", "live", { timeout: 30_000 });
  await page.locator('[data-stage-item="game.dialogue.text"]').focus();
  const panel = page.getByTestId("stage-inspector").locator(".stage-format.panel");
  await expect(panel.locator(".v2-hex")).toHaveValue("Обычный");
  await expect(panel.locator(".v2-swatch i")).toHaveCSS("background-color", "rgb(251, 232, 208)");
});

test("a drag over the editor's words selects nothing; a field still selects (15)", async ({ page }) => {
  await openDemo(page);
  const heading = (await page.getByRole("heading", { name: "Scenes" }).boundingBox())!;
  await page.mouse.move(heading.x + 2, heading.y + 4);
  await page.mouse.down();
  await page.mouse.move(heading.x + 120, heading.y + 160, { steps: 5 });
  await page.mouse.up();
  expect(await page.evaluate(() => String(getSelection()))).toBe("");
  const title = page.getByLabel("Scene title");
  await title.selectText();
  expect(await title.evaluate((node: HTMLInputElement) => node.selectionEnd! - node.selectionStart!)).toBeGreaterThan(0);
});

test("ru: where an answer leads is whole, in two rows if need be, and the digit on a scene is explained (15)", async ({ page }) => {
  await openDemo(page, "ru");
  await act(page, `s.mutateProject((project) => ({ ...project, meta: { ...project.meta, variables: [...(project.meta.variables ?? []), { id: "key", name: "Ключ", kind: "bool", default: false }] },
    scenes: { ...project.scenes, rooftop: { ...project.scenes.rooftop, exit: { type: "end" }, steps: [{ type: "line", id: "l", text: "Куда?" }, { type: "choice", id: "c", options: [
      { label: "Туда", then: "continue", condition: { all: [{ variable: "key", op: "eq", value: true }] } }, { label: "Сюда", then: "continue" }] }, { type: "jump", id: "j", to: "" }] } } }))`);
  await page.getByTestId("moment-1").click();
  await expect(page.getByTestId("stage-destination-0").locator(".stage-destination-button span").last()).toHaveText("→ Продолжить здесь");
  await expect(page.getByTestId("stage-destination-1").locator(".stage-destination-button span").last()).toHaveText("→ Продолжить здесь");
  // The number has a sign and the colour of the gravest problem (#epdah6ze):
  // an unchosen scene is an error, an unreachable scene only a warning.
  const counts = page.locator(".scene-list .scene-problems");
  await expect(counts.first()).toHaveAttribute("title", /^Проблем в сцене: \d+$/);
  await expect(counts.first()).toHaveText(/^⚠ \d+$/);
  const colours = () => page.evaluate(() => {
    const state = (window as any).__VN_EDITOR_STORE__.getState();
    const probe = document.querySelector(".v2-shell")!.appendChild(document.createElement("i"));
    const token = (name: string) => { probe.style.color = `var(${name})`; return getComputedStyle(probe).color; };
    const known = { error: token("--v2-bad"), warning: token("--v2-warn") };
    probe.remove();
    const scenes = Object.values<any>(state.snapshot.project.scenes);
    return [...document.querySelectorAll(".scene-list button.scene")].flatMap((row) => {
      const id = scenes.find((scene) => scene.title === row.querySelector("span")!.textContent)!.id;
      const own = state.snapshot.issues.filter((issue: any) => issue.scene === id);
      const badge = row.querySelector(".scene-problems");
      const worst = own.some((issue: any) => issue.severity === "error") ? "error" : "warning";
      const right = own.length ? Boolean(badge) && getComputedStyle(badge!).color === known[worst] : !badge;
      return [`${own.length ? worst : "none"}:${right}`];
    });
  });
  await expect.poll(colours).toContain("error:true");
  expect((await colours()).filter((row) => row.endsWith("false"))).toEqual([]);
  // One line high, as the "start" sign beside it.
  const height = async (sign: string) => (await page.locator(`.scene-list ${sign}`).first().boundingBox())!.height;
  expect(await height(".scene-problems.of-error")).toBeLessThanOrEqual((await height(".badge:not(.scene-problems)")) + 1);
});

test("the problems number is red with an error, amber without one, on the rail as on the Map and the strip (#9efjegsa)", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.locator(".scene-list button.scene").first()).toBeVisible();
  const rail = page.getByTestId("rail-problems-count");
  const colour = (at: Locator, property: "color" | "backgroundColor") => at.evaluate((node, name) => {
    const probe = document.querySelector(".v2-shell")!.appendChild(document.createElement("i"));
    const token = (value: string) => { probe.style.color = `var(${value})`; return getComputedStyle(probe).color; };
    const known: Record<string, string> = { [token("--v2-bad")]: "red", [token("--v2-warn")]: "amber" };
    probe.remove();
    return known[getComputedStyle(node)[name as "color"]] ?? getComputedStyle(node)[name as "color"];
  }, property);
  await expect(rail).toHaveCount(0);
  // Nothing leads to a new scene: only worth a look. An unchosen scene is an error.
  await act(page, `s.mutateProject((project) => ({ ...project, scenes: { ...project.scenes, lost: { ...Object.values(project.scenes)[0], id: "lost", title: "Lost", exit: { type: "end" }, steps: [{ type: "line", id: "l", text: "Hello" }] } } }))`);
  const check = async (tone: string, scene: string) => {
    await expect.poll(() => rail.count()).toBe(1);
    await expect.poll(() => colour(rail, "backgroundColor")).toBe(tone);
    await expect(rail).toHaveText(String(await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().snapshot.issues.length)));
    await expect.poll(() => colour(page.locator(".scene-list button.scene", { hasText: scene }).locator(".scene-problems"), "color")).toBe(tone);
    await page.getByRole("button", { name: "Map", exact: true }).click();
    await expect.poll(() => colour(page.locator(".react-flow__node", { hasText: scene }).locator(".scene-problems"), "color")).toBe(tone);
    await page.locator(".rail").getByRole("button", { name: "Scenes", exact: true }).click();
  };
  await check("amber", "Lost");
  await act(page, `s.mutateProject((project) => ({ ...project, scenes: { ...project.scenes, lost: { ...project.scenes.lost, steps: [{ type: "jump", id: "j", to: "" }] } } }))`);
  await check("red", "Lost");
});
