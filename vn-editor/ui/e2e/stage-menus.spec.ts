// #4kz4dwq2: a menu opened on the stage lies over everything else there, inside
// the stage, and gives way to Esc or a press elsewhere without another effect.
import { expect, test, type Locator, type Page } from "@playwright/test";

type Lang = "en" | "ru";
type Win = { __VN_EDITOR_STORE__: { getState: () => any } };

const PAGE = /mock-player\/index\.html/;
const words = {
  en: { open: "Open demo project", goesOn: "Continue here", more: "More" },
  ru: { open: "Открыть демо-проект", goesOn: "Продолжить здесь", more: "Ещё" },
} as const;
const LABELS = ["First", "Second", "Third"];

/** Rooftop with one line and a choice of three, the choice on the stage. */
async function open(page: Page, lang: Lang, { row = false, people = 0 } = {}) {
  await page.setViewportSize({ width: 1280, height: 800 });
  if (row) {
    // Answers side by side, as a theme with a horizontal choice draws them.
    await page.route(PAGE, async (route) => {
      const response = await route.fetch();
      const css = "<style>#still-stage .still-choices { left: 4% !important; right: 4% !important; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 1vw; }</style>";
      await route.fulfill({ response, body: (await response.text()).replace("</head>", `${css}</head>`) });
    });
  }
  await page.addInitScript((locale) => localStorage.setItem("vn-editor-locale", locale), lang);
  await page.goto("/");
  await page.getByRole("button", { name: words[lang].open }).click();
  await page.waitForFunction(() => Boolean((window as unknown as Win).__VN_EDITOR_STORE__?.getState().sceneId));
  await page.evaluate(({ LABELS, people }) => {
    const state = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    state.selectScene("rooftop");
    state.mutateProject((project: any) => {
      const anna = project.characters.anna;
      const characters = { ...project.characters };
      for (let at = 0; at < people; at += 1) characters[`guest${at}`] = { ...anna, id: `guest${at}`, display_name: `Guest ${at + 1}` };
      const steps = [
        ...project.scenes.rooftop.steps.filter((step: any) => step.type === "background" || step.type === "show"),
        { type: "line", id: "one", speaker: "anna", text: "One two three" },
        { type: "choice", id: "pick", options: LABELS.map((label) => ({ label, then: "continue" })) },
      ];
      return { ...project, characters, scenes: { ...project.scenes, rooftop: { ...project.scenes.rooftop, steps, exit: { type: "end" } } } };
    });
  }, { LABELS, people });
}

async function openChoice(page: Page) {
  const cards = page.locator('[data-testid^="moment-col-"]');
  await expect(cards).toHaveCount(2);
  await page.getByTestId("moment-1").click();
  await expect(page.locator('[data-stage-item^="game.choice."]')).toHaveCount(3, { timeout: 15_000 });
}

const project = (page: Page) => page.evaluate(() => JSON.stringify((window as unknown as Win).__VN_EDITOR_STORE__.getState().snapshot.project));
const selection = (page: Page) => page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().visualSelectedId as string | null);
const tag = (page: Page, index: number) => page.getByTestId(`stage-destination-${index}`).locator(".stage-destination-button");

/** Nothing of the menu is outside the stage, and the middle and both ends of
 * every item belong to that item. */
async function expectOnTop(page: Page, menu: Locator) {
  await expect(menu).toBeVisible();
  const stage = (await page.getByTestId("story-stage").boundingBox())!;
  const box = (await menu.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(stage.x);
  expect(box.y).toBeGreaterThanOrEqual(stage.y);
  expect(box.x + box.width).toBeLessThanOrEqual(stage.x + stage.width);
  expect(box.y + box.height).toBeLessThanOrEqual(stage.y + stage.height);
  const covered = await menu.locator("button").evaluateAll((items) =>
    items.flatMap((item) => {
      item.scrollIntoView({ block: "nearest" });
      const { left, top, width, height } = item.getBoundingClientRect();
      return [0.04, 0.5, 0.96]
        .map((share) => document.elementFromPoint(left + width * share, top + height / 2))
        .filter((hit) => !item.contains(hit))
        .map((hit) => `${item.textContent} under ${hit?.className}`);
    }),
  );
  expect(covered).toEqual([]);
}

/** A press where the item is, whatever lies there. */
async function press(page: Page, target: Locator) {
  const box = (await target.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

for (const lang of ["en", "ru"] as const) {
  for (const row of [false, true]) {
    test(`${lang}: every place an answer can lead to is in reach, answers in a ${row ? "row" : "column"}`, async ({ page }) => {
      await open(page, lang, { row });
      await openChoice(page);
      const menu = page.getByTestId("stage-destination-menu");
      for (const index of [0, 1, 2]) {
        await tag(page, index).click();
        await expectOnTop(page, menu);
        await expect(menu.getByRole("menuitemradio").first()).toHaveText(words[lang].goesOn);
        // The next answer's tag used to lie over it.
        const item = menu.getByRole("menuitemradio", { name: "Talking with Anna", exact: true });
        await press(page, item);
        await expect(menu).toHaveCount(0);
        await expect(tag(page, index)).toContainText("Talking with Anna");
      }
    });
  }

  test(`${lang}: Esc or a press elsewhere closes the menu and does nothing else`, async ({ page }) => {
    await open(page, lang);
    await openChoice(page);
    const menu = page.getByTestId("stage-destination-menu");
    const before = await project(page);
    const selected = await selection(page);
    const unchanged = async () => {
      await expect(menu).toHaveCount(0);
      expect(await project(page)).toBe(before);
      expect(await selection(page)).toBe(selected);
      await expect(page.getByTestId("stage-answer-text")).toHaveCount(0);
    };
    await tag(page, 0).click();
    await expect(menu).toBeVisible();
    await page.keyboard.press("Escape");
    await unchanged();
    // From inside the menu the keyboard is back on the tag.
    await tag(page, 0).click();
    await menu.getByRole("menuitemradio").first().focus();
    await page.keyboard.press("Escape");
    await unchanged();
    await expect(tag(page, 0)).toBeFocused();
    // On an answer's own button: its words are not opened by this press…
    await tag(page, 0).click();
    await expect(menu).toBeVisible();
    await press(page, page.locator('[data-stage-item="game.choice.2"]'));
    await unchanged();
    // …only by the next one.
    await press(page, page.locator('[data-stage-item="game.choice.2"]'));
    await expect.poll(() => selection(page)).toBe("game.choice.2");
    await page.keyboard.press("Escape");
    // Outside the stage it closes too; another tag opens its own menu at once.
    await tag(page, 1).click();
    await tag(page, 0).click();
    await expect(menu).toHaveCount(1);
    await expect(tag(page, 0)).toHaveAttribute("aria-expanded", "true");
    await page.locator(".v2-strip").click({ position: { x: 5, y: 5 } });
    await expect(menu).toHaveCount(0);
    expect(await project(page)).toBe(before);
  });

  test(`${lang}: the list of speakers and the More box are whole and on top; Esc keeps the typing`, async ({ page }) => {
    await open(page, lang, { people: 12 });
    await page.getByTestId("moment-0").click();
    const line = page.locator('[data-stage-item="game.dialogue.text"]');
    await expect(line).toBeAttached({ timeout: 15_000 });
    await line.focus();
    await page.keyboard.press("Enter");
    const field = page.getByTestId("stage-text");
    await expect(field).toHaveAttribute("data-ready", "true");
    const more = page.getByTestId("stage-format-bar").getByRole("button", { name: words[lang].more });
    await more.click();
    await expectOnTop(page, page.getByTestId("stage-format-more"));
    await more.click();

    const menu = page.getByTestId("stage-speaker-menu");
    await page.getByTestId("stage-speaker").click();
    await expectOnTop(page, menu);
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(field).toHaveAttribute("data-ready", "true");
    await page.getByTestId("stage-speaker").click();
    await press(page, page.locator('[data-stage-item="game.background"]'));
    await expect(menu).toHaveCount(0);
    await expect(page.locator(".stage-text-field")).toBeFocused();
    await page.getByTestId("stage-speaker").click();
    const guest = menu.getByRole("option", { name: "Guest 12", exact: true });
    await guest.scrollIntoViewIfNeeded();
    await press(page, guest);
    await expect(page.getByTestId("stage-panel-speaker")).toHaveValue("guest11");
  });
}
