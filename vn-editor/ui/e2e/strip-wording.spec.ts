import { expect, test, type Page } from "@playwright/test";
import { en, ru } from "../src/i18n";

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
const metAnna = { all: [{ variable: "met_anna", op: "eq", value: true }] };

const store = (page: Page) => page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState().visualSelectedId);


const quotes = { en: (text: string) => `“${text}”`, ru: (text: string) => `«${text}»` };

for (const lang of ["en", "ru"] as const) {
  // The words come from the dictionary, never typed here.
  const d = lang === "en" ? en : ru;
  const q = quotes[lang];

  test(`P2-1: the strip's footer says how the scene really ends: end, go to, answers, conditions (${lang})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDemo(page, lang);
    const footer = page.getByTestId("moment-next");
    const heading = page.getByTestId("moment-ending");

    // The QA case: an answer leaves in the middle, the scene itself ends the story.
    await setScene(page, "rooftop", [line("a"), climbOrStay, line("b", "Home again")], { type: "end" });
    await expect(footer).toHaveAttribute("data-ending", "end");
    await expect(heading).toHaveText(d["strip.end"]);
    // The answer that leaves earlier is not where the story goes; it is named, muted, as earlier.
    await expect(page.getByTestId("moment-earlier")).toContainText(d["strip.earlier"]);
    await expect(page.getByTestId("moment-earlier").getByTestId("moment-earlier-talk")).toContainText(q("Climb"));

    // A Go to scene.
    await setScene(page, "rooftop", [line("a")], { type: "goto", scene: "hallway" });
    await expect(footer).toHaveAttribute("data-ending", "goes");
    await expect(heading).toHaveText(d["strip.next"]);
    await expect(page.getByTestId("moment-next-hallway")).toHaveText("Hallway");
    await expect(page.getByTestId("moment-earlier")).toHaveCount(0);

    // A last jump that always happens is the end too.
    await setScene(page, "rooftop", [line("a"), { id: "j", type: "jump", to: "talk" }], { type: "end" });
    await expect(footer).toHaveAttribute("data-ending", "goes");
    await expect(heading).toHaveText(d["strip.next"]);
    await expect(page.getByTestId("moment-next-talk")).toHaveText("Talking with Anna");

    // The last step is a choice that leaves: the answers decide; "Go home" goes on to the end.
    await setScene(page, "rooftop", [line("a"), climbOrStay], { type: "end" });
    await expect(footer).toHaveAttribute("data-ending", "answers");
    await expect(heading).toHaveText(d["strip.answersDecide"]);
    await expect(page.getByTestId("moment-next-talk")).toHaveText(`${q("Climb")} → Talking with Anna`);
    await expect(page.getByTestId("moment-end-way")).toHaveText(`${q("Go home")} → ${d["strip.end"]}`);
    // Its card says what the moment asks, with the right plural.
    await expect(page.getByTestId("moment-1").locator(".v2-moment-tx")).toHaveText(`${d["strip.add.choice"]}: ${lang === "en" ? "2 answers" : "2 ответа"}`);

    // Mixed: the "continue" answers take the scene's own exit, one row per target.
    await setScene(page, "rooftop", [line("a"), climbOrStay], { type: "goto", scene: "hallway" });
    await expect(footer).toHaveAttribute("data-ending", "answers");
    await expect(page.getByTestId("moment-next-talk")).toHaveText(`${q("Climb")} → Talking with Anna`);
    await expect(page.getByTestId("moment-next-hallway")).toHaveText(`${q("Go home")} → Hallway`);

    // A conditional last jump: "if … → scene", "otherwise → …".
    await setScene(page, "rooftop", [line("a"), { id: "j", type: "jump", to: "talk", when: metAnna }], { type: "goto", scene: "hallway" });
    await expect(footer).toHaveAttribute("data-ending", "conditions");
    await expect(heading).toHaveText(d["strip.conditionsDecide"]);
    const ifWord = d["strip.ifWay"].split(" ")[0];
    await expect(page.getByTestId("moment-next-talk")).toHaveText(new RegExp(`^${ifWord} .+ → Talking with Anna$`));
    await expect(page.getByTestId("moment-next-hallway")).toHaveText(d["strip.otherwiseWay"].replace("{scene}", "Hallway"));

    // A branch exit, with a target scene that is gone: said in the warning colour.
    await setScene(page, "rooftop", [line("a")], { type: "branch", cases: [{ condition: metAnna, target: "talk" }], default: "old_scene" });
    await expect(footer).toHaveAttribute("data-ending", "conditions");
    await expect(page.getByTestId("moment-next-talk")).toHaveText(new RegExp(`^${ifWord} .+ → Talking with Anna$`));
    const gone = page.getByTestId("moment-gone-way");
    await expect(gone).toHaveText(d["strip.otherwiseWay"].replace("{scene}", d["strip.sceneDeleted"]));
    await expect(gone).toHaveClass(/gone/);
    expect(await gone.evaluate((node) => getComputedStyle(node).color)).not.toBe(await heading.evaluate((node) => getComputedStyle(node).color));

    // Many ways out earlier: three, then "and N more".
    await setScene(page, "rooftop", [
      { id: "j1", type: "jump", to: "talk", when: metAnna },
      { id: "j2", type: "jump", to: "hallway", when: metAnna },
      { id: "j3", type: "jump", to: "gone_one", when: metAnna },
      { id: "j4", type: "jump", to: "gone_two", when: metAnna },
      line("a"),
    ], { type: "end" });
    await expect(footer).toHaveAttribute("data-ending", "end");
    const earlier = page.getByTestId("moment-earlier");
    await expect(earlier.getByTestId("moment-earlier-talk")).toBeVisible();
    await expect(earlier.getByTestId("moment-earlier-hallway")).toBeVisible();
    await expect(earlier.getByTestId("moment-gone-way")).toHaveText(d["strip.sceneDeleted"]);
    await expect(page.getByTestId("moment-earlier-more")).toHaveText(d["strip.andMore"].replace("{count}", "1"));
    // The strip does not cut them off: in a low 1280×720 window every way out
    // stays inside the strip's height (it scrolls sideways instead); a narrow
    // but tall 1280×800 window wraps them, inside the strip's width too.
    for (const [height, sideways] of [[720, true], [800, false]] as const) {
      await page.setViewportSize({ width: 1280, height });
      await expect.poll(() => page.evaluate((sideways) => {
        const strip = document.querySelector('[data-testid="strip-moments"]')!.getBoundingClientRect();
        const ways = [...document.querySelectorAll('[data-testid="moment-next"] [data-testid^="moment-"]')].map((node) => node.getBoundingClientRect()).filter((rect) => rect.width > 0);
        return ways.length > 0 && ways.every((way) => way.top >= strip.top - 1 && way.bottom <= strip.bottom + 1 && (sideways || way.right <= strip.right + 1));
      }, sideways), `1280×${height}`).toBe(true);
    }
    await page.setViewportSize({ width: 1440, height: 900 });

    // Clicking the words still opens how the scene ends.
    await heading.click();
    await expect(page.getByTestId("stage-inspector")).toBeVisible();
  });

  test(`P2-3: every step card says what it holds, translated (${lang})`, async ({ page }) => {
    await openDemo(page, lang);
    const long = "This line is much too long to fit on a card of the strip";
    const all: Array<[Step, string, string]> = [
      [{ id: "s1", type: "background", asset: "assets/images/bg_hallway.png" }, d["strip.add.background"], "bg hallway"],
      [{ id: "s1b", type: "background", asset: "" }, d["strip.add.background"], d["card.notChosen"]],
      [{ id: "s2", type: "show", character: "anna", expression: "smile", position: "center" }, d["strip.add.show"], "· smile"],
      [{ id: "s3", type: "line", speaker: "anna", text: "Nice view" }, d["strip.add.line"], ": Nice view"],
      [{ id: "s3b", type: "line", text: "" }, d["strip.add.line"], d["card.emptyLine"]],
      [{ id: "s3c", type: "line", text: long }, d["strip.add.line"], "This line is much too long to fit on a…"],
      [{ id: "s4", type: "line", text: "Chapter one", presentation: "caption" }, d["strip.add.caption"], "Chapter one"],
      [{ id: "s5", type: "music", asset: "assets/audio/theme.ogg", loop: true }, d["strip.add.music"], `theme ${d["summary.loop"]}`],
      [{ id: "s6", type: "sound", asset: "assets/audio/chime.mp3" }, d["strip.add.sound"], "chime"],
      [{ id: "s7", type: "camera", zoom: 1.5, duration_ms: 400 }, d["strip.add.camera"], `×1.5 · ${d["card.ms"].replace("{ms}", "400")}`],
      [{ id: "s8", type: "camera_shake", strength: 0.4, duration_ms: 250 }, d["strip.add.camera_shake"], d["card.ms"].replace("{ms}", "250")],
      [{ id: "s9", type: "scene_effect", blur: 2 }, d["strip.add.scene_effect"], d["card.blur"].replace("{value}", "2")],
      [{ id: "s10", type: "insert_show", insert: "note", asset: "assets/images/theme_panel.png", position: "center", width: 0.3, style: "default", z: 0 }, d["strip.add.insert_show"], "theme panel"],
      [{ id: "s11", type: "insert_hide", insert: "note" }, d["strip.add.insert_hide"], "note"],
      [{ id: "s12", type: "set", variable: "met_anna", value: true }, d["strip.add.set"], `Met Anna = ${d["condition.yes"]}`],
      [{ id: "s13", type: "hotspots", complete: "manual", hotspots: [] }, d["strip.add.hotspots"], "0"],
      [{ id: "s14", type: "choice", options: [{ label: "A", then: "continue" }, { label: "B", then: "continue" }] }, d["strip.add.choice"], lang === "en" ? "2 answers" : "2 ответа"],
      [{ id: "s14b", type: "choice", options: [1, 2, 3, 4, 5].map((n) => ({ label: `A${n}`, then: "continue" })) }, d["strip.add.choice"], lang === "en" ? "5 answers" : "5 ответов"],
      [{ id: "s15", type: "hide", character: "anna" }, d["strip.add.hide"], ""],
      [{ id: "s16", type: "jump", to: "hallway" }, d["strip.add.jump"], "Hallway"],
      [{ id: "s17", type: "jump", to: "old_scene" }, d["strip.add.jump"], d["strip.sceneDeleted"]],
    ];
    await setScene(page, "rooftop", all.map(([step]) => step), { type: "end" });
    await page.getByTestId("strip-mode-toggle").click();
    await expect(page.getByTestId("strip-steps")).toBeVisible();
    for (const [index, [step, kind, detail]] of all.entries()) {
      const card = page.getByTestId(`strip-step-${index}`);
      await expect(card.locator("b"), step.id).toHaveText(kind);
      await expect(card.locator("em"), step.id).toContainText(detail);
      // Never a raw type or value word.
      for (const raw of ["manual", "blur", "default", "true", "false", "bg_hallway", "theme_panel"]) {
        if (!`${kind} ${detail}`.includes(raw)) await expect(card, `${step.id}: ${raw}`).not.toContainText(new RegExp(`\\b${raw}\\b`));
      }
      if (!`${kind} ${detail}`.toLowerCase().includes(step.type)) await expect(card, step.id).not.toContainText(new RegExp(`\\b${step.type}\\b`));
    }
    // A jump to a deleted scene is in the warning colour.
    await expect(page.getByTestId(`strip-step-${all.length - 1}`)).toHaveClass(/gone/);
  });

  test(`P2-4: Screens opens with the screen on view in its inspector, not the scene's choice (${lang})`, async ({ page }) => {
    await openDemo(page, lang);
    // The demo's first scene ends with a choice: pick its first answer on the stage.
    await page.getByTestId("moment-2").click();
    const answer = page.locator('[data-stage-item="game.choice.0"]');
    await expect(answer).toBeAttached({ timeout: 15_000 });
    await answer.click({ force: true });
    await expect.poll(() => store(page)).toBe("game.choice.0");

    await page.locator(".rail").getByRole("button", { name: lang === "en" ? "Screens" : "Экраны", exact: true }).click();
    await expect(page.getByTestId("strip-card-title")).toHaveClass(/active/);
    await expect.poll(() => store(page)).toBeNull();
    // Nothing is selected: the panel names the screen on view (as the preview does) and offers what to add.
    const empty = page.getByTestId("v2-empty-design");
    await expect(empty).toBeVisible();
    await expect(page.getByTestId("v2-empty-screen")).toHaveText(d["preview.screen.title"]);
    await expect(page.getByTestId("v2-empty-screen")).toHaveAttribute("data-screen", "title");
    await expect(empty).toContainText(d["visual.editMode"]);
    await expect(page.getByTestId("v2-inspector")).toHaveCount(0);
    await expect(page.getByTestId("v2-panel")).not.toContainText(lang === "en" ? "Space between answers" : "Между ответами");
  });

  test(`P2-4: a Screens element opened from Problems is still selected, after a stage selection (${lang})`, async ({ page }) => {
    await openDemo(page, lang);
    await page.getByTestId("moment-2").click();
    const answer = page.locator('[data-stage-item="game.choice.0"]');
    await expect(answer).toBeAttached({ timeout: 15_000 });
    await answer.click({ force: true });
    await expect.poll(() => store(page)).toBe("game.choice.0");
    // What a Problems card's "Open" does for a help row's issue.
    await page.evaluate(() => {
      (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState()
        .focusIssue({ kind: "screens_invalid", field: "help[1].rows[1].action", severity: "warning", message: "probe" });
    });
    await expect.poll(() => page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState().visualHelpRow)).toEqual({ section: 1, row: 1 });
    await expect(page.getByTestId("v2-inspector")).toBeVisible();
    await expect(page.getByTestId("v2-empty-design")).toHaveCount(0);
    await expect(page.getByTestId("visual-outline-row")).toHaveAttribute("data-visual-row", "1");
  });

  test(`P2-4: "All settings" from the every-scene panel opens Screens with that element selected (${lang})`, async ({ page }) => {
    await openDemo(page, lang);
    await page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { setVisualSelectedId: (id: string) => void } } }).__VN_EDITOR_STORE__.getState().setVisualSelectedId("game.dialogue.box"));
    await page.locator(".stage-theme").getByTestId("open-all-settings").click();
    await expect(page.getByTestId("v2-all-settings")).toBeVisible();
    await expect.poll(() => store(page)).toBe("game.dialogue.box");
  });

  for (const mode of ["box", "adv"] as const) {
    test(`P2-9: a moment with no line shows a ghost box where the ${mode} dialogue box is; a click adds a line and types in it (${lang})`, async ({ page }) => {
      await openDemo(page, lang);
      if (mode === "adv") {
        await page.evaluate(() => {
          const state = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
          const theme = state.snapshot.theme;
          state.updateTheme({ ...theme, dialogue: { ...theme.dialogue, mode: "adv" } });
        });
      }
      await setScene(page, "hallway", [line("l1", "First"), { id: "late_bg", type: "background", asset: "assets/images/bg_rooftop.png" }], { type: "end" });
      await page.getByTestId("moment-1").click();
      const ghost = page.getByTestId("stage-ghost-line");
      await expect(ghost).toHaveText(d["stage.ghostLine"]);
      // Where the theme puts the dialogue box (ghostLineRect, the player's
      // geometry; unit-tested, and checked against the native player's pixels:
      // the web mock draws its own simplified box). The box: low and wide; adv:
      // a full-width band down to the frame's bottom.
      // Measured in one go, and only once two reads agree: a theme change
      // reloads the preview, and the ghost is drawn again meanwhile.
      const measure = () => page.evaluate(() => {
        const node = document.querySelector<HTMLElement>('[data-testid="stage-ghost-line"]');
        const parent = node?.offsetParent;
        if (!node || !parent) return null;
        const box = (r: DOMRect) => ({ x: r.x, y: r.y, width: r.width, height: r.height });
        return { frame: box(parent.getBoundingClientRect()), at: box(node.getBoundingClientRect()) };
      });
      let last = "";
      await expect.poll(async () => {
        const now = JSON.stringify(await measure());
        const same = now !== "null" && now === last;
        last = now;
        return same;
      }, { timeout: 15_000 }).toBe(true);
      const { frame, at } = JSON.parse(last) as { frame: { x: number; y: number; width: number; height: number }; at: { x: number; y: number; width: number; height: number } };
      expect(at.y).toBeGreaterThan(frame.y + frame.height / 2);
      expect(at.y + at.height).toBeLessThanOrEqual(frame.y + frame.height + 1);
      expect(at.width).toBeGreaterThan(frame.width * 0.8);
      if (mode === "adv") {
        expect(Math.abs(at.y + at.height - (frame.y + frame.height))).toBeLessThanOrEqual(1);
        expect(Math.abs(at.width - frame.width)).toBeLessThanOrEqual(1);
      }

      await ghost.click();
      await expect.poll(async () => (await sceneSteps(page, "hallway")).map((step) => step.type)).toEqual(["line", "background", "line"]);
      await expect(ghost).toHaveCount(0);
      // The line's box is on the stage now.
      await expect(page.locator('[data-stage-item="game.dialogue.box"]')).toBeAttached();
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

  test(`P2-9: the ghost is a button for the keyboard, one Undo takes its line away, and a choice has none (${lang})`, async ({ page }) => {
    await openDemo(page, lang);
    const steps: Step[] = [line("l1", "First"), { id: "late_bg", type: "background", asset: "assets/images/bg_rooftop.png" }];
    await setScene(page, "hallway", steps, { type: "end" });
    await page.getByTestId("moment-1").click();
    const ghost = page.getByTestId("stage-ghost-line");
    await expect(ghost).toBeVisible();
    await ghost.focus();
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await sceneSteps(page, "hallway")).map((step) => step.type)).toEqual(["line", "background", "line"]);
    await expect(page.locator(".stage-text-field")).toBeFocused();
    await page.keyboard.press("Escape");
    await page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState().undo());
    await expect.poll(async () => (await sceneSteps(page, "hallway")).map((step) => step.id)).toEqual(["l1", "late_bg"]);

    // A jump not taken shows the next line on the stage: no ghost over it.
    await setScene(page, "hallway", [line("l0", "Before"), { id: "j", type: "jump", to: "talk", when: { all: [{ variable: "met_anna", op: "eq", value: true }] } }, line("l2", "Shown next")], { type: "end" });
    await page.getByTestId("moment-1").click();
    await expect(page.getByTestId("moment-1")).toHaveClass(/active/);
    await expect(page.locator('[data-stage-item="game.dialogue.box"]')).toBeAttached({ timeout: 15_000 });
    await expect(ghost).toHaveCount(0);

    // A moment that asks a choice, or the scene's end choice, gets no ghost over its answers.
    await setScene(page, "hallway", [line("l1", "First"), climbOrStay], { type: "end" });
    await page.getByTestId("moment-1").click();
    await expect(page.getByTestId("moment-1")).toHaveClass(/active/);
    await expect(page.locator('[data-stage-item="game.choice.0"]')).toBeAttached({ timeout: 15_000 });
    await expect(ghost).toHaveCount(0);
    await page.locator(".v2-scene-switch select").selectOption("rooftop");
    await page.getByTestId("moment-2").click();
    await expect(page.locator('[data-stage-item="game.choice.0"]')).toBeAttached({ timeout: 15_000 });
    await expect(ghost).toHaveCount(0);
  });
}
