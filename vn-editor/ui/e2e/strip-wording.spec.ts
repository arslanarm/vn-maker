import { expect, test, type Page } from "@playwright/test";

// #bv6e5jhp: the strip's footer says the scene's real end (P2-1), every step
// card says what it holds in words (P2-3), Screens opens with the screen on
// view in its inspector (P2-4), and a moment with no line has a ghost box
// that adds one (P2-9).

type Step = Record<string, unknown> & { id: string; type: string };
type Store = { getState: () => any };

async function openDemo(page: Page, lang: "en" | "ru") {
  await page.goto("/");
  await page.getByTestId("language-switch").selectOption(lang);
  await page.getByRole("button", { name: lang === "en" ? "Open demo project" : "Открыть демо-проект" }).click();
  await expect(page.getByTestId("strip-moments")).toBeVisible();
}

/** Replace a scene's steps and exit (and show that scene). */
async function setScene(page: Page, id: string, steps: Step[], exit: unknown) {
  await page.evaluate(({ id, steps, exit }) => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__;
    store.getState().mutateProject((project: any) => ({ ...project, scenes: { ...project.scenes, [id]: { ...project.scenes[id], steps, exit } } }));
  }, { id, steps, exit });
  await page.locator(".v2-scene-switch select").selectOption(id);
}

async function sceneSteps(page: Page, id: string): Promise<Step[]> {
  return page.evaluate((id) => (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState().snapshot.project.scenes[id].steps, id);
}

const line = (id: string, text = "Hello"): Step => ({ id, type: "line", text });
const climbOrStay: Step = { id: "ask", type: "choice", options: [{ label: "Climb", then: { goto: "talk" } }, { label: "Go home", then: "continue" }] };

const words = {
  en: { end: "End of the story", goes: "Then the story goes to", answers: "Answers decide", earlier: "Can leave earlier:", climb: "“Climb”", home: "“Go home”", ghost: "Click to add a line", choice: "Choice: 2 answers" },
  ru: { end: "Конец истории", goes: "Дальше история идёт сюда", answers: "Решают ответы", earlier: "Раньше можно уйти:", climb: "«Climb»", home: "«Go home»", ghost: "Нажмите, чтобы добавить реплику", choice: "Выбор: 2 ответа" },
};

for (const lang of ["en", "ru"] as const) {
  const w = words[lang];

  test(`P2-1: the strip's footer says how the scene really ends: end, go to, answers (${lang})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDemo(page, lang);
    const footer = page.getByTestId("moment-next");

    // The QA case: an answer leaves in the middle, the scene itself ends the story.
    await setScene(page, "rooftop", [line("a"), climbOrStay, line("b", "Home again")], { type: "end" });
    await expect(footer).toHaveAttribute("data-ending", "end");
    await expect(page.getByTestId("moment-ending")).toHaveText(w.end);
    // The answer that leaves earlier is not where the story goes; it is named as earlier.
    await expect(page.getByTestId("moment-earlier")).toContainText(w.earlier);
    await expect(page.getByTestId("moment-earlier").getByTestId("moment-earlier-talk")).toContainText(w.climb);

    // A Go to scene.
    await setScene(page, "rooftop", [line("a")], { type: "goto", scene: "hallway" });
    await expect(footer).toHaveAttribute("data-ending", "goes");
    await expect(page.getByTestId("moment-ending")).toHaveText(w.goes);
    await expect(page.getByTestId("moment-next-hallway")).toHaveText("Hallway");
    await expect(page.getByTestId("moment-earlier")).toHaveCount(0);

    // A last jump that always happens is the end too.
    await setScene(page, "rooftop", [line("a"), { id: "j", type: "jump", to: "talk" }], { type: "end" });
    await expect(footer).toHaveAttribute("data-ending", "goes");
    await expect(page.getByTestId("moment-ending")).toHaveText(w.goes);
    await expect(page.getByTestId("moment-next-talk")).toHaveText("Talking with Anna");

    // The last step is a choice that leaves: the answers decide; "Go home" goes on to the end.
    await setScene(page, "rooftop", [line("a"), climbOrStay], { type: "end" });
    await expect(footer).toHaveAttribute("data-ending", "answers");
    await expect(page.getByTestId("moment-ending")).toHaveText(w.answers);
    await expect(page.getByTestId("moment-next-talk")).toHaveText(`${w.climb} → Talking with Anna`);
    await expect(page.getByTestId("moment-end-way")).toHaveText(`${w.home} → ${w.end}`);
    // Its card says what the moment asks.
    await expect(page.getByTestId("moment-1").locator(".v2-moment-tx")).toHaveText(w.choice);

    // Clicking the words still opens how the scene ends.
    await page.getByTestId("moment-ending").click();
    await expect(page.getByTestId("stage-inspector")).toBeVisible();
  });

  test(`P2-3: every step card says what it holds, translated (${lang})`, async ({ page }) => {
    await openDemo(page, lang);
    const all: Array<[Step, { en: [string, string]; ru: [string, string] }]> = [
      [{ id: "s1", type: "background", asset: "assets/images/bg_hallway.png" }, { en: ["Background", "bg_hallway"], ru: ["Фон", "bg_hallway"] }],
      [{ id: "s2", type: "show", character: "anna", expression: "smile", position: "center" }, { en: ["Character enters", "· smile"], ru: ["Персонаж входит", "· smile"] }],
      [{ id: "s3", type: "line", speaker: "anna", text: "Nice view" }, { en: ["Line", ": Nice view"], ru: ["Реплика", ": Nice view"] }],
      [{ id: "s4", type: "line", text: "Chapter one", presentation: "caption" }, { en: ["Caption", "Chapter one"], ru: ["Субтитр", "Chapter one"] }],
      [{ id: "s5", type: "music", asset: "assets/audio/theme.ogg", loop: true }, { en: ["Music", "theme (loop)"], ru: ["Музыка", "theme (повтор)"] }],
      [{ id: "s6", type: "sound", asset: "assets/audio/chime.mp3" }, { en: ["Sound effect", "chime"], ru: ["Звуковой эффект", "chime"] }],
      [{ id: "s7", type: "camera", zoom: 1.5, duration_ms: 400 }, { en: ["Camera", "×1.5 · 400 ms"], ru: ["Камера", "×1.5 · 400 мс"] }],
      [{ id: "s8", type: "camera_shake", strength: 0.4, duration_ms: 250 }, { en: ["Shake", "250 ms"], ru: ["Тряска", "250 мс"] }],
      [{ id: "s9", type: "scene_effect", blur: 2 }, { en: ["Blur, dim, tint", "blur 2"], ru: ["Размытие, затемнение, оттенок", "размытие 2"] }],
      [{ id: "s10", type: "insert_show", insert: "note", asset: "assets/images/theme_panel.png", position: "center", width: 0.3, style: "default", z: 0 }, { en: ["Picture on top", "theme_panel"], ru: ["Картинка поверх", "theme_panel"] }],
      [{ id: "s11", type: "insert_hide", insert: "note" }, { en: ["Hide picture on top", "note"], ru: ["Скрыть картинку поверх", "note"] }],
      [{ id: "s12", type: "set", variable: "met_anna", value: true }, { en: ["Remember something", "Met Anna = Yes"], ru: ["Запомнить значение", "Met Anna = Да"] }],
      [{ id: "s13", type: "hotspots", complete: "manual", hotspots: [] }, { en: ["Hotspots", "0 hotspots"], ru: ["Активные зоны", "0 зон"] }],
      [{ id: "s14", type: "choice", options: [{ label: "A", then: "continue" }, { label: "B", then: "continue" }] }, { en: ["Choice", "2 answers"], ru: ["Выбор", "2 ответа"] }],
      [{ id: "s15", type: "hide", character: "anna" }, { en: ["Character leaves", ""], ru: ["Персонаж уходит", ""] }],
      [{ id: "s16", type: "jump", to: "hallway" }, { en: ["Jump to scene", "Hallway"], ru: ["Переход к сцене", "Hallway"] }],
    ];
    await setScene(page, "rooftop", all.map(([step]) => step), { type: "end" });
    await page.getByTestId("strip-mode-toggle").click();
    await expect(page.getByTestId("strip-steps")).toBeVisible();
    for (const [index, [step, said]] of all.entries()) {
      const card = page.getByTestId(`strip-step-${index}`);
      const [kind, detail] = said[lang];
      await expect(card.locator("b"), step.type).toHaveText(kind);
      await expect(card.locator("em"), step.type).toContainText(detail);
      // Never the step's raw type (unless it is the word itself, "0 hotspots").
      if (!`${kind} ${detail}`.toLowerCase().includes(step.type)) await expect(card, step.type).not.toContainText(new RegExp(`\\b${step.type}\\b`));
    }
  });

  test(`P2-4: Screens opens with the screen on view in its inspector, not the scene's choice (${lang})`, async ({ page }) => {
    await openDemo(page, lang);
    // The demo's first scene ends with a choice: pick its first answer on the stage.
    await page.getByTestId("moment-2").click();
    const answer = page.locator('[data-stage-item="game.choice.0"]');
    await expect(answer).toBeAttached({ timeout: 15_000 });
    await answer.click({ force: true });
    await expect.poll(() => page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState().visualSelectedId)).toBe("game.choice.0");

    await page.locator(".rail").getByRole("button", { name: lang === "en" ? "Screens" : "Экраны", exact: true }).click();
    await expect(page.getByTestId("strip-card-title")).toHaveClass(/active/);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState().visualSelectedId)).toBeNull();
    // Nothing is selected: the panel offers what to add to the screen on view, not the choice's settings.
    await expect(page.getByTestId("v2-empty-design")).toBeVisible();
    await expect(page.getByTestId("v2-inspector")).toHaveCount(0);
    await expect(page.getByTestId("v2-panel")).not.toContainText(lang === "en" ? "Space between answers" : "Между ответами");
  });

  test(`P2-9: a moment with no line shows a ghost box; a click adds a line and types in it (${lang})`, async ({ page }) => {
    await openDemo(page, lang);
    await setScene(page, "hallway", [line("l1", "First"), { id: "late_bg", type: "background", asset: "assets/images/bg_rooftop.png" }], { type: "end" });
    await page.getByTestId("moment-1").click();
    const ghost = page.getByTestId("stage-ghost-line");
    await expect(ghost).toHaveText(w.ghost);
    // Where the dialogue box is drawn for a line.
    const stage = (await page.getByTestId("story-stage").boundingBox())!;
    const box = (await ghost.boundingBox())!;
    expect(box.y).toBeGreaterThan(stage.y + stage.height / 2);
    expect(box.width).toBeGreaterThan(stage.width / 2);

    await ghost.click();
    await expect.poll(async () => (await sceneSteps(page, "hallway")).map((step) => step.type)).toEqual(["line", "background", "line"]);
    await expect(ghost).toHaveCount(0);
    // The new line has the cursor: typing goes into it.
    await expect(page.locator(".stage-text-field")).toBeFocused();
    await page.keyboard.type("Ghost words");
    await expect.poll(async () => (await sceneSteps(page, "hallway"))[2].text).toBe("Ghost words");
    await expect(page.getByTestId("moment-1").locator(".v2-moment-tx")).toHaveText("Ghost words");

    // A moment with a line has no ghost.
    await page.getByTestId("moment-0").click();
    await expect(page.getByTestId("moment-0")).toHaveClass(/active/);
    await expect(ghost).toHaveCount(0);
  });
}
