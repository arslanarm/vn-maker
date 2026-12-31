// #e9htg3ve: the editor's own words on the stage never lie over an answer or
// over each other: the name of the framed answer, where each answer leads, and
// the hint of a stage without a background.
import { expect, test, type Locator, type Page } from "@playwright/test";

type Lang = "en" | "ru";
type Win = { __VN_EDITOR_STORE__: { getState: () => any } };
type Setup = { css: string; answers: number; label?: string; condition?: boolean; empty?: boolean };
type Rect = { x: number; y: number; width: number; height: number };

const PAGE = /mock-player\/index\.html/;
const words = {
  en: { open: "Open demo project", answer: (n: number) => `Answer ${n}`, hidden: "hidden", hint: "Drag a picture here from the shelf", pictures: "Pictures", scene: "The long night on the old roof, before dawn" },
  ru: { open: "Открыть демо-проект", answer: (n: number) => `Ответ ${n}`, hidden: "скрыт", hint: "Перетащите сюда картинку с полки", pictures: "Картинки", scene: "Долгая ночь на старой крыше, перед рассветом" },
} as const;
const LONG = {
  en: "Tell her everything that happened that night on the old roof and ask her not to say a word about it to anyone",
  ru: "Рассказать ей всё, что случилось той ночью на старой крыше, и попросить её никому об этом не говорить",
} as const;

/** Fills several rows of a full-width button, to its very edges. */
const FULL = { en: `${LONG.en} ${LONG.en}`, ru: `${LONG.ru} ${LONG.ru}` } as const;

/** Where the player draws the answers, as themes place them. */
const row = (top: string) => `left: 4% !important; right: 4% !important; top: ${top} !important; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 1vw;`;
const column = (left: string, right: string, top: string) => `left: ${left} !important; right: ${right} !important; top: ${top} !important;`;

async function open(page: Page, lang: Lang, setup: Setup) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.route(PAGE, async (route) => {
    const response = await route.fetch();
    const css = `<style>#still-stage .still-choices { ${setup.css} }</style>`;
    await route.fulfill({ response, body: (await response.text()).replace("</head>", `${css}</head>`) });
  });
  await page.addInitScript((locale) => localStorage.setItem("vn-editor-locale", locale), lang);
  await page.goto("/");
  await page.getByRole("button", { name: words[lang].open }).click();
  await page.waitForFunction(() => Boolean((window as unknown as Win).__VN_EDITOR_STORE__?.getState().sceneId));
  await page.evaluate(({ setup, scene }) => {
    const state = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    state.selectScene("rooftop");
    state.mutateProject((project: any) => {
      const condition = setup.condition ? { condition: { all: [{ variable: "found_key", op: "eq", value: true }] } } : {};
      const options = Array.from({ length: setup.answers }, (_, at) => ({ label: setup.label ?? `Answer no. ${at + 1}`, then: { goto: "hallway" }, ...(at === 1 ? condition : {}) }));
      const steps = [
        ...(setup.empty ? [] : project.scenes.rooftop.steps.filter((step: any) => step.type === "background")),
        { type: "line", id: "one", text: "One two three" },
        { type: "choice", id: "pick", options },
      ];
      const variables = [...(project.meta.variables ?? []), { id: "found_key", name: "Key", kind: "bool", default: false }];
      return {
        ...project,
        meta: { ...project.meta, variables },
        scenes: { ...project.scenes, hallway: { ...project.scenes.hallway, title: scene }, rooftop: { ...project.scenes.rooftop, steps, exit: { type: "end" } } },
      };
    });
  }, { setup, scene: words[lang].scene });
  await expect(page.locator('[data-testid^="moment-col-"]')).toHaveCount(2);
}

async function openChoice(page: Page, count: number) {
  await page.getByTestId("moment-1").click();
  await expect(page.locator('[data-stage-item^="game.choice."]')).toHaveCount(count, { timeout: 15_000 });
}

const button = (page: Page, index: number) => page.locator(`[data-stage-item="game.choice.${index}"]`);
const destination = (page: Page, index: number) => page.getByTestId(`stage-destination-${index}`).locator(".stage-destination-button");
const name = (page: Page) => page.getByTestId("stage-selected").locator(".stage-tag");
const box = async (it: Locator): Promise<Rect> => (await it.boundingBox())!;

const overlap = (a: Rect, b: Rect) =>
  a.x + a.width > b.x + 0.6 && b.x + b.width > a.x + 0.6 && a.y + a.height > b.y + 0.6 && b.y + b.height > a.y + 0.6;

/** Frames the answer without opening its words. */
async function frame(page: Page, index: number) {
  await button(page, index).focus();
  await expect(page.getByTestId("stage-selected")).toHaveAttribute("data-stage-id", `game.choice.${index}`);
}

/** The player has measured the answers: ten long ones are crowded, and the
 * panel says so at that very moment. Before it there are no tags on the buttons. */
const measured = (page: Page) => expect(page.getByTestId("stage-answers-crowded")).toBeVisible({ timeout: 20_000 });

/** All tags are on the stage, clear of every answer and of each other. */
async function expectClear(page: Page, count: number, tags: Locator[]) {
  const stage = await box(page.getByTestId("story-stage"));
  const answers = await Promise.all(Array.from({ length: count }, (_, at) => box(button(page, at))));
  const placed = await Promise.all(tags.map(box));
  placed.forEach((tag, at) => {
    expect(tag.x, `tag ${at}`).toBeGreaterThanOrEqual(stage.x - 0.6);
    expect(tag.y, `tag ${at}`).toBeGreaterThanOrEqual(stage.y - 0.6);
    expect(tag.x + tag.width, `tag ${at}`).toBeLessThanOrEqual(stage.x + stage.width + 0.6);
    expect(tag.y + tag.height, `tag ${at}`).toBeLessThanOrEqual(stage.y + stage.height + 0.6);
    answers.forEach((answer, other) => expect(overlap(tag, answer), `tag ${at} over answer ${other}`).toBe(false));
    placed.slice(at + 1).forEach((other, next) => expect(overlap(tag, other), `tag ${at} over tag ${at + 1 + next}`).toBe(false));
  });
  return { answers, placed };
}

for (const lang of ["en", "ru"] as const) {
  const w = words[lang];

  for (const count of [2, 3, 4]) {
    test(`${lang}: in a row of ${count} each tag is under its own button, no wider than it`, async ({ page }) => {
      await open(page, lang, { css: row("40%"), answers: count, condition: true });
      await openChoice(page, count);
      const tags = Array.from({ length: count }, (_, at) => destination(page, at));
      for (let at = 0; at < count; at += 1) {
        await frame(page, at);
        await expect(name(page)).toHaveText(w.answer(at + 1));
        await expect(name(page)).toBeVisible();
        const { answers, placed } = await expectClear(page, count, [...tags, name(page)]);
        expect(placed[at].width).toBeLessThanOrEqual(answers[at].width + 0.6);
        expect(placed[at].x + placed[at].width / 2).toBeCloseTo(answers[at].x + answers[at].width / 2, 0);
        expect(placed[at].y - answers[at].y - answers[at].height).toBeCloseTo(4, 0);
      }
      // The arrow stays; a name that does not fit is cut, and the tooltip has it all.
      for (const [at, tag] of tags.entries()) {
        const shown = (await tag.locator("span").last().textContent())!;
        expect(shown.startsWith("→ ")).toBe(true);
        expect(shown === `→ ${w.scene}` || /[^\s,—–]…$/u.test(shown), shown).toBe(true);
        if (shown.endsWith("…") || at === 1) await expect(tag).toHaveAttribute("title", new RegExp(`→ ${w.scene}$`));
        expect(await tag.locator("span").last().evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
      }
      await expect(page.getByTestId("stage-answer-hidden-if-1")).toContainText(w.hidden);
    });
  }

  for (const low of [false, true]) {
    test(`${lang}: in a row at the ${low ? "bottom" : "top"} the name is on the far side of its tag`, async ({ page }) => {
      await open(page, lang, { css: row(low ? "85%" : "1%"), answers: 3 });
      await openChoice(page, 3);
      const tags = [0, 1, 2].map((at) => destination(page, at));
      await frame(page, 1);
      const { answers, placed } = await expectClear(page, 3, [...tags, name(page)]);
      if (low) {
        expect(placed[1].y).toBeLessThan(answers[1].y);
        expect(placed[3].y).toBeLessThan(placed[1].y);
      } else {
        expect(placed[1].y).toBeGreaterThan(answers[1].y);
        expect(placed[3].y).toBeGreaterThan(placed[1].y);
      }
    });
  }

  for (const [side, right] of [["right", "20%"], ["left", "26%"]] as const) {
    test(`${lang}: in a column at the top the name goes to the ${side}, where the tags are not`, async ({ page }) => {
      await open(page, lang, { css: column("20%", right, "2%"), answers: 3 });
      await openChoice(page, 3);
      const tags = [0, 1, 2].map((at) => destination(page, at));
      for (const at of [0, 1, 2]) {
        await frame(page, at);
        await expect(name(page)).toBeVisible();
        const { answers, placed } = await expectClear(page, 3, [...tags, name(page)]);
        if (at === 0 && side === "right") expect(placed[3].x).toBeGreaterThan(answers[0].x + answers[0].width);
        if (at === 0 && side === "left") expect(placed[3].x + placed[3].width).toBeLessThan(answers[0].x);
      }
    });
  }

  test(`${lang}: the name is left out only when a column fills the stage's width at its top`, async ({ page }) => {
    await open(page, lang, { css: column("0%", "0%", "1%"), answers: 10, label: FULL[lang] });
    await openChoice(page, 10);
    await frame(page, 0);
    await expect(name(page)).toHaveAttribute("data-place", "none");
    await expect(name(page)).toBeHidden();
    // Nor is there room for where the answers lead.
    await measured(page);
    await expect(page.locator(".stage-destination-button")).toHaveCount(0);
    // The frame still says which answer it is.
    await expect(page.getByTestId("stage-selected")).toBeVisible();
    // The moment without answers has its names as before.
    await page.getByTestId("moment-0").click();
    await page.locator('[data-stage-item="game.dialogue.text"]').focus();
    await expect(name(page)).toBeVisible();
  });

  /** How wide the words of an answer are, by the player's own letters. */
  const inked = (page: Page, index: number) => page.evaluate((at) => {
    const frame = Array.from(document.querySelectorAll("iframe")).find((one) => one.contentDocument?.querySelector("#still-choices > div"))!;
    const range = frame.contentDocument!.createRange();
    range.selectNodeContents(frame.contentDocument!.querySelectorAll("#still-choices > div .choice-label")[at]!);
    const words = range.getBoundingClientRect();
    return { right: frame.getBoundingClientRect().left + words.right * (frame.getBoundingClientRect().width / frame.contentWindow!.innerWidth) };
  }, index);

  for (const [side, css] of [["right", column("14%", "26%", "30%")], ["left", column("36%", "4%", "30%")]] as const) {
    test(`${lang}: beside a column all tags are on the ${side}, whole in two rows or cut as in a row`, async ({ page }) => {
      await open(page, lang, { css, answers: 3, condition: true });
      await openChoice(page, 3);
      const tags = [0, 1, 2].map((at) => destination(page, at));
      const { answers, placed } = await expectClear(page, 3, tags);
      for (const [at, tag] of tags.entries()) {
        if (side === "right") expect(placed[at].x - answers[at].x - answers[at].width).toBeCloseTo(8, 0);
        else expect(answers[at].x - placed[at].x - placed[at].width).toBeCloseTo(8, 0);
        const shown = (await tag.locator("span").last().textContent())!;
        const twoRows = await tag.evaluate((node) => node.classList.contains("two-rows"));
        if (twoRows) expect(shown).toBe(`→ ${w.scene}`);
        // A hidden answer's tag may be wider: its name can be whole.
        else if (at !== 1 || shown.endsWith("…")) expect(shown).toMatch(/^→ .*[^\s,—–]…$/u);
        expect(await tag.locator("span").last().evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
        if (shown.endsWith("…")) await expect(tag).toHaveAttribute("title", new RegExp(`→ ${w.scene}$`));
      }
      await expect(page.getByTestId("stage-answer-hidden-if-1")).toContainText(w.hidden);
    });
  }

  test(`${lang}: on a full-width column the tag is on its button, right of the words, and its menu works`, async ({ page }) => {
    await open(page, lang, { css: column("0%", "0%", "20%"), answers: 3, condition: true });
    await openChoice(page, 3);
    for (const at of [0, 1, 2]) {
      const tag = destination(page, at);
      await expect(tag).toContainText(`→ ${w.scene}`);
      const [answer, placed, words] = [await box(button(page, at)), await box(tag), await inked(page, at)];
      expect(answer.x + answer.width - placed.x - placed.width).toBeCloseTo(8, 0);
      expect(placed.x).toBeGreaterThanOrEqual(words.right + 7);
      expect(placed.y).toBeGreaterThanOrEqual(answer.y - 0.6);
      expect(placed.y + placed.height).toBeLessThanOrEqual(answer.y + answer.height + 0.6);
    }
    await destination(page, 0).click();
    const menu = page.getByTestId("stage-destination-menu");
    await expect(menu).toBeVisible();
    const stage = await box(page.getByTestId("story-stage"));
    const list = await box(menu);
    expect(list.x).toBeGreaterThanOrEqual(stage.x);
    expect(list.x + list.width).toBeLessThanOrEqual(stage.x + stage.width);
    await menu.getByRole("menuitemradio").first().click();
    await expect(destination(page, 0)).not.toContainText(w.scene);
  });

  test(`${lang}: with a player that can't measure the words each answer of a full-width column has an arrow`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("vn-mock-old-choices", "1"));
    await open(page, lang, { css: column("0%", "0%", "20%"), answers: 3, condition: true });
    await openChoice(page, 3);
    for (const at of [0, 1, 2]) {
      const tag = destination(page, at);
      // The mark of the hidden answer is only in the tooltip.
      await expect(tag).toHaveText("→");
      await expect(tag).toHaveAttribute("title", new RegExp(`${at === 1 ? `^${w.hidden} .*` : "^"}→ ${w.scene}$`));
      const [answer, placed] = [await box(button(page, at)), await box(tag)];
      expect(answer.x + answer.width - placed.x - placed.width).toBeCloseTo(8, 0);
      await tag.click();
      await expect(page.getByTestId("stage-destination-menu")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("stage-destination-menu")).toHaveCount(0);
    }
  });

  /** Notes every bare arrow that is ever on the stage. */
  const watchArrows = (page: Page) => page.evaluate(() => {
    const seen = ((window as unknown as { __arrows: string[] }).__arrows = [] as string[]);
    const look = () => document.querySelectorAll(".stage-destination-button.arrow").forEach((node) => seen.push(node.getAttribute("aria-label") ?? ""));
    new MutationObserver(look).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    look();
  });
  const arrows = (page: Page) => page.evaluate(() => (window as unknown as { __arrows: string[] }).__arrows);

  test(`${lang}: an answer not measured in time gets no arrow, and is measured again`, async ({ page }) => {
    await page.addInitScript(() => {
      if (localStorage.getItem("vn-mock-busy-choices") === null) localStorage.setItem("vn-mock-busy-choices", "1");
    });
    await open(page, lang, { css: column("0%", "0%", "20%"), answers: 3 });
    await watchArrows(page);
    await openChoice(page, 3);
    // Asked again after an attempt without an answer.
    await expect.poll(() => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem("vn-mock-busy-asked") ?? "{}") as Record<string, number>).filter((times) => times >= 2).length), { timeout: 20_000 }).toBe(3);
    await expect(page.locator(".stage-destination-button")).toHaveCount(0);
    await page.evaluate(() => localStorage.setItem("vn-mock-busy-choices", "0"));
    for (const at of [0, 1, 2]) await expect(destination(page, at)).toContainText(`→ ${w.scene}`, { timeout: 15_000 });
    expect(await arrows(page)).toEqual([]);
  });

  test(`${lang}: only the answer being typed has no tag on its button`, async ({ page }) => {
    await open(page, lang, { css: column("0%", "0%", "20%"), answers: 3 });
    await openChoice(page, 3);
    await expect(page.locator(".stage-destination-button")).toHaveCount(3);
    const answer = await box(button(page, 1));
    await page.mouse.click(answer.x + answer.width / 2, answer.y + answer.height / 2);
    await expect(destination(page, 1)).toHaveCount(0);
    await page.keyboard.press("End");
    await page.keyboard.type("!!");
    for (const at of [0, 2]) await expect(destination(page, at)).toContainText(`→ ${w.scene}`);
    await expect(destination(page, 1)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(destination(page, 1)).toContainText(`→ ${w.scene}`);
  });

  test(`${lang}: a tag on its button gets shorter, then only an arrow, then goes, as the words get longer`, async ({ page }) => {
    // By what is free right of the words: a name, an arrow, nothing.
    await open(page, lang, { css: column("0%", "0%", "20%"), answers: 1, label: "x" });
    await openChoice(page, 1);
    await expect(destination(page, 0)).toBeVisible();
    const wide = (await box(button(page, 0))).width;
    const say = (label: string) => page.evaluate(async (label) => {
      // Until these very words are measured there is no tag, whatever their width.
      const answered = new Promise<void>((resolve) => window.addEventListener("message", ({ data }) => {
        if (data?.op === "choice_text" && data.text?.source === label) resolve();
      }));
      (window as unknown as Win).__VN_EDITOR_STORE__.getState().mutateProject((project: any) => ({
        ...project,
        scenes: { ...project.scenes, rooftop: { ...project.scenes.rooftop, steps: project.scenes.rooftop.steps.map((step: any) => (step.type === "choice" ? { ...step, options: [{ ...step.options[0], label }] } : step)) } },
      }));
      await answered;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }, label);
    /** One row of words with about `free` pixels right of it. */
    const fill = async (free: number) => {
      const letters = await page.evaluate((width) => {
        const label = Array.from(document.querySelectorAll("iframe")).map((one) => one.contentDocument?.querySelector("#still-choices .choice-label")).find(Boolean)!;
        const probe = label.ownerDocument.createElement("canvas").getContext("2d")!;
        const style = label.ownerDocument.defaultView!.getComputedStyle(label);
        probe.font = `${style.fontSize} ${style.fontFamily}`;
        return Math.floor(width / probe.measureText("n").width);
      }, wide - 2 * free);
      await say("n".repeat(letters));
    };
    const words = destination(page, 0).locator("span").last();
    await fill(140);
    await expect(words).toHaveText(/^→ .{7,}[^\s,]…$/u);
    await fill(55);
    await expect(words).toHaveText("→");
    await expect(destination(page, 0)).toHaveAttribute("title", `→ ${w.scene}`);
    const small = await box(destination(page, 0));
    expect(small.x).toBeGreaterThanOrEqual((await inked(page, 0)).right + 7);
    // The target is 24 px high, more than the tag.
    await page.mouse.click(small.x + small.width / 2, small.y - 0.5);
    await expect(page.getByTestId("stage-destination-menu")).toBeVisible();
    await page.keyboard.press("Escape");
    await fill(28);
    await expect(destination(page, 0)).toHaveCount(0);
    // The scene is still chosen in the panel.
    await frame(page, 0);
    await expect(page.getByLabel(lang === "ru" ? "Ведёт" : "Leads to").first()).toBeVisible();
  });

  test(`${lang}: the hint of an empty stage keeps clear of the answers, and a picture can be dropped on one`, async ({ page }) => {
    await open(page, lang, { css: column("20%", "20%", "12%"), answers: 3, empty: true });
    const hint = page.getByTestId("stage-empty-hint");
    // Without answers it is in the middle, as before.
    await page.getByTestId("moment-0").click();
    await expect(hint).toHaveText(w.hint);
    const stage = await box(page.getByTestId("story-stage"));
    const middle = await box(hint);
    expect(middle.x + middle.width / 2 - stage.x).toBeCloseTo(stage.width / 2, 0);
    expect((middle.y + middle.height / 2 - stage.y) / stage.height).toBeCloseTo(0.42, 2);
    await openChoice(page, 3);
    await expect(hint).toBeVisible();
    await expect(hint).toHaveText(w.hint);
    const { placed, answers } = await expectClear(page, 3, [0, 1, 2].map((at) => destination(page, at)).concat(hint));
    expect(placed[3].y).toBeGreaterThan(answers[2].y + answers[2].height);
    expect(placed[3].height).toBeCloseTo(middle.height, 0);

    // Dropped right on an answer.
    const shelf = page.getByTestId("stage-shelf");
    await shelf.getByRole("radio", { name: w.pictures }).click();
    const tile = await box(shelf.getByTestId("shelf-tile").first());
    await page.mouse.move(tile.x + tile.width / 2, tile.y + tile.height / 2);
    await page.mouse.down();
    await page.mouse.move(answers[1].x + 40, answers[1].y + 10, { steps: 6 });
    await expect(page.getByTestId("stage-drop")).toBeVisible();
    await page.mouse.up();
    const backgrounds = () => page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().snapshot.project.scenes.rooftop.steps.filter((step: any) => step.type === "background").length);
    await expect.poll(backgrounds).toBe(1);
    await expect(hint).toHaveCount(0);
  });

  test(`${lang}: the hint is not shown where it does not fit whole`, async ({ page }) => {
    await open(page, lang, { css: column("20%", "20%", "4%"), answers: 10, label: LONG[lang], empty: true });
    await openChoice(page, 10);
    await expect(page.getByTestId("stage-empty-hint")).toBeHidden();
  });
}
