// #yyv7m7pe: the "Scene starts" / "Scene ends" chips scrub the scene change on
// the stage when the player declares `scene_transition_scrub` (the mock does;
// `vn-mock-no-scene-scrub=1` is a player from R8, without it). Each test runs
// in English and Russian.
import { expect, test, type Page } from "@playwright/test";

type Lang = "en" | "ru";
const LANGS: Lang[] = ["en", "ru"];

const words = {
  en: {
    open: "Open demo project",
    seconds: "s",
    instant: "This scene change is instant. Pick an effect to see it",
    scene: "Use ▶ to watch a scene change",
    start: "Shown: the start of the game, from the theme colour",
    sceneStarts: "Plays once, when the scene starts",
    sceneEnds: "Plays once, when the scene ends",
    toMany: (scene: string) => `Shown: going on to “${scene}” (first of 2 scenes)`,
    from: (scene: string) => `Shown: coming from “${scene}”`,
    exitWins: (scene: string) => `Playing now: the end of “${scene}”, which takes priority over this setting.`,
    routeWins: (scene: string) => `Playing now: the transition set on the way from “${scene}”, which takes priority over this setting.`,
  },
  ru: {
    open: "Открыть демо-проект",
    seconds: "с",
    instant: "Сцена сменяется сразу. Выберите эффект, чтобы его увидеть",
    scene: "Смену сцены смотрите кнопкой ▶",
    start: "Показано: начало игры, из цвета темы",
    sceneStarts: "Играет один раз, когда сцена начинается",
    sceneEnds: "Играет один раз, когда сцена заканчивается",
    toMany: (scene: string) => `Показано: переход в «${scene}» (первая из 2 сцен)`,
    from: (scene: string) => `Показано: переход из «${scene}»`,
    exitWins: (scene: string) => `Сейчас играет «Конец сцены» в «${scene}»: он главнее этой настройки.`,
    routeWins: (scene: string) => `Сейчас играет переход этого пути из «${scene}»: он главнее этой настройки.`,
  },
} as const;

type Scene = { title: string; steps: { id: string }[]; enter_transition?: unknown; exit_transition?: unknown; exit: { type: string; options?: Record<string, unknown>[] } };
type Project = { scenes: Record<string, Scene> };
type Store = { getState: () => { snapshot: { project: Project }; sceneId: string; selectScene: (id: string) => void; mutateProject: (f: (p: Project) => Project) => void } };
type Win = { __VN_EDITOR_STORE__: Store; __vnScrubLog?: Record<string, unknown>[] };

async function openDemo(page: Page, lang: Lang, setup?: () => Promise<void>) {
  await page.goto("/");
  if (setup) await setup();
  if (lang === "ru") await page.getByTestId("language-switch").selectOption("ru");
  await page.getByRole("button", { name: words[lang].open }).click();
  await expect(page.frameLocator('iframe[data-testid="preview-frame"]').locator("#still-scene")).toBeVisible({ timeout: 10000 });
  await expect(page.getByTestId("moment-effect-0-sceneIn")).toBeVisible();
}

const scene = (page: Page, id: string) =>
  page.evaluate((id) => (window as unknown as Win).__VN_EDITOR_STORE__.getState().snapshot.project.scenes[id], id);
const lastScrub = (page: Page) => page.evaluate(() => {
  const log = (window as unknown as Win).__vnScrubLog ?? [];
  return log[log.length - 1];
});
const stage = (page: Page) => page.frameLocator('iframe[data-testid="preview-frame"]').locator("body");

async function setEffect(page: Page, kind: string, seconds: string) {
  const panel = page.getByTestId("stage-inspector");
  await panel.locator(`[data-testid=effect-kinds] [data-kind="${kind}"]`).click();
  const time = panel.locator("[data-testid=effect-time] input[type=number]");
  await time.fill(seconds);
  await time.press("Enter");
}

for (const lang of LANGS) {
  test(`${lang}: Scene starts scrubs the start scene in from the colour`, async ({ page }) => {
    await openDemo(page, lang);
    await page.getByTestId("moment-effect-0-sceneIn").click();
    const bar = page.getByTestId("scrub-bar");
    // The demo has no scene effect yet: the bar says so, ▶ still works.
    await expect(bar).toHaveAttribute("data-mode", "sceneInstant");
    await expect(page.getByTestId("scrub-why")).toHaveText(words[lang].instant);
    await expect(stage(page)).toHaveAttribute("data-mock-scrub", "colour>rooftop@0");
    // Nothing leads into the start scene: from the colour into its first moment.
    const rooftop = await scene(page, "rooftop");
    const asked = await lastScrub(page);
    expect(asked.from_scene).toBeUndefined();
    expect(asked.to_scene).toBe("rooftop");
    expect(rooftop.steps.map((step) => step.id)).toContain(asked.to_step);

    // Give it an effect: the bar scrubs it.
    await setEffect(page, "fade", "0.5");
    await expect.poll(async () => (await scene(page, "rooftop")).enter_transition).toEqual({ kind: "fade", duration_ms: 500 });
    await expect(bar).toHaveAttribute("data-mode", "scrub");
    const track = page.getByTestId("scrub-track");
    await track.focus();
    await page.keyboard.press("End");
    await expect(stage(page)).toHaveAttribute("data-mock-scrub", "colour>rooftop@500");
    await page.keyboard.press("Home");
    await expect(stage(page)).toHaveAttribute("data-mock-scrub", "colour>rooftop@0");
    for (let i = 0; i < 5; i += 1) await page.keyboard.press("ArrowRight");
    // Part-way: after 0 and before the end.
    await expect(stage(page)).toHaveAttribute("data-mock-scrub", /^colour>rooftop@([1-9]\d?|[1-4]\d\d)$/);

    // Closing the chip settles the stage on the moment again.
    await page.getByTestId("moment-effect-0-sceneIn").click();
    await expect(bar).toHaveCount(0);
    await expect(stage(page)).not.toHaveAttribute("data-mock-scrub", /.+/);
  });

  test(`${lang}: Scene ends scrubs into the scene the first answer leads to`, async ({ page }) => {
    await openDemo(page, lang);
    // The chip is on the scene's last moment.
    const count = await page.locator('[data-testid^="moment-col-"]').count();
    await page.getByTestId(`moment-${count - 1}`).click();
    // The end choice's answers are labelled with where they lead...
    await expect(page.getByTestId("stage-destination-0")).toBeVisible();
    const chip = page.locator('[data-testid^="moment-effect-"][data-testid$="-sceneOut"]');
    await chip.click();
    // ...but not over the next scene coming in.
    await expect(page.getByTestId("stage-destination-0")).toHaveCount(0);
    const bar = page.getByTestId("scrub-bar");
    await expect(bar).toHaveAttribute("data-mode", "sceneInstant");
    await setEffect(page, "dissolve", "0.5");
    await expect.poll(async () => (await scene(page, "rooftop")).exit_transition).toEqual({ kind: "dissolve", duration_ms: 500 });
    await expect(bar).toHaveAttribute("data-mode", "scrub");
    // Rooftop ends with a choice; its first answer goes to "talk".
    const track = page.getByTestId("scrub-track");
    await track.focus();
    await page.keyboard.press("End");
    await expect(stage(page)).toHaveAttribute("data-mock-scrub", "rooftop>talk@500");
    const asked = await lastScrub(page);
    expect(asked.option).toBe(0);
    const [rooftop, talk] = [await scene(page, "rooftop"), await scene(page, "talk")];
    expect(rooftop.steps.map((step) => step.id)).toContain(asked.from_step);
    expect(talk.steps.map((step) => step.id)).toContain(asked.to_step);
    // Half-way reads in the language's own numbers.
    await page.getByTestId("scrub-track").press("Home");
    await expect(stage(page)).toHaveAttribute("data-mock-scrub", "rooftop>talk@0");
    const box = (await track.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(stage(page)).toHaveAttribute("data-mock-scrub", /^rooftop>talk@2\d\d$/);
    await expect(page.getByTestId("scrub-time")).toContainText(words[lang].seconds);
  });

  test(`${lang}: a player from before the scene scrub keeps ▶ for scene changes`, async ({ page }) => {
    await openDemo(page, lang, async () => {
      await page.evaluate(() => localStorage.setItem("vn-mock-no-scene-scrub", "1"));
    });
    await page.getByTestId("moment-effect-0-sceneIn").click();
    const bar = page.getByTestId("scrub-bar");
    await expect(bar).toHaveAttribute("data-mode", "scene");
    await expect(page.getByTestId("scrub-why")).toHaveText(words[lang].scene);
    await expect(page.getByTestId("scrub-play")).toBeEnabled();
    expect((await page.evaluate(() => (window as unknown as Win).__vnScrubLog ?? [])).some((entry) => "to_scene" in entry)).toBe(false);
    // Effects inside the scene still scrub on it.
    await page.getByTestId("moment-effect-0-entrance").click();
    await expect(bar).toHaveAttribute("data-mode", "scrub");
  });
}

for (const lang of LANGS) {
  test(`${lang}: the panel says which scenes the bar blends`, async ({ page }) => {
    await openDemo(page, lang);
    // The start scene comes in from the colour.
    await page.getByTestId("moment-effect-0-sceneIn").click();
    await expect(page.getByTestId("scene-change-shown")).toHaveText(words[lang].start);
    await expect(page.getByTestId("scene-change-override")).toHaveCount(0);
    // The scope note says when a scene chip plays, not "when this moment starts".
    await expect(page.getByTestId("effect-panel")).toContainText(words[lang].sceneStarts);
    // Its ending leads to two scenes; the first answer's is shown.
    const count = await page.locator('[data-testid^="moment-col-"]').count();
    await page.getByTestId(`moment-${count - 1}`).click();
    await page.locator('[data-testid^="moment-effect-"][data-testid$="-sceneOut"]').click();
    const talk = (await scene(page, "talk")).title;
    await expect(page.getByTestId("scene-change-shown")).toHaveText(words[lang].toMany(talk));
    await expect(page.getByTestId("effect-panel")).toContainText(words[lang].sceneEnds);
    // One way into "talk": from the rooftop.
    await page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().selectScene("talk"));
    await page.getByTestId("moment-effect-0-sceneIn").click();
    const rooftop = (await scene(page, "rooftop")).title;
    await expect(page.getByTestId("scene-change-shown")).toHaveText(words[lang].from(rooftop));
    await expect(page.getByTestId("scene-change-override")).toHaveCount(0);
  });

  test(`${lang}: when another setting plays instead, the panel says which and opens it`, async ({ page }) => {
    await openDemo(page, lang);
    const set = (patch: (project: Project) => Project) =>
      page.evaluate((source) => {
        const store = (window as unknown as Win).__VN_EDITOR_STORE__;
        // eslint-disable-next-line no-new-func
        store.getState().mutateProject(new Function(`return (${source})`)() as (p: Project) => Project);
      }, patch.toString());
    // The rooftop's end plays over talk's start.
    await set((project) => ({ ...project, scenes: { ...project.scenes,
      rooftop: { ...project.scenes.rooftop, exit_transition: { kind: "dissolve", duration_ms: 400 } },
      talk: { ...project.scenes.talk, enter_transition: { kind: "fade", duration_ms: 300 } } } }));
    await page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().selectScene("talk"));
    await page.getByTestId("moment-effect-0-sceneIn").click();
    const rooftop = (await scene(page, "rooftop")).title;
    const note = page.getByTestId("scene-change-override");
    await expect(note).toHaveAttribute("data-kind", "exit");
    await expect(note.locator("small")).toHaveText(words[lang].exitWins(rooftop));
    // The bar plays what wins: the rooftop's 0.4 s dissolve.
    await page.getByTestId("scrub-track").focus();
    await page.keyboard.press("End");
    await expect(stage(page)).toHaveAttribute("data-mock-scrub", "rooftop>talk@400");
    // «Open» goes to the rooftop's "Scene ends" chip.
    await page.getByTestId("scene-change-open").click();
    await expect.poll(() => page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().sceneId)).toBe("rooftop");
    await expect(page.getByTestId("stage-inspector")).toHaveAttribute("data-effect", "sceneOut");
    await expect(page.locator('[data-testid^="moment-effect-"][data-testid$="-sceneOut"]')).toHaveAttribute("aria-pressed", "true");

    // An answer's own transition plays over both.
    await set((project) => {
      const rooftop = project.scenes.rooftop;
      const options = (rooftop.exit.options ?? []).map((option, index) => (index === 0 ? { ...option, transition: { kind: "wipe", direction: "left", duration_ms: 300 } } : option));
      return { ...project, scenes: { ...project.scenes, rooftop: { ...rooftop, exit: { ...rooftop.exit, options } } } };
    });
    await expect(note).toHaveAttribute("data-kind", "route");
    await expect(note.locator("small")).toHaveText(words[lang].routeWins(rooftop));
    // «Open» goes to the rooftop's ending, where the answer is set.
    await page.getByTestId("scene-change-open").click();
    await expect(page.getByTestId("stage-inspector")).toHaveAttribute("data-ending", "choice");
  });

  test(`${lang}: a player from before the scene scrub shows no such lines`, async ({ page }) => {
    await openDemo(page, lang, async () => {
      await page.evaluate(() => localStorage.setItem("vn-mock-no-scene-scrub", "1"));
    });
    await page.getByTestId("moment-effect-0-sceneIn").click();
    await expect(page.getByTestId("stage-inspector")).toHaveAttribute("data-effect", "sceneIn");
    await expect(page.getByTestId("scene-change-lines")).toHaveCount(0);
  });
}
