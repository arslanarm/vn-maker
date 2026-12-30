import { expect, test, type Page } from "@playwright/test";

type Step = { id: string; type: string; speaker?: string; text?: string; options?: Array<{ label: string; then: unknown }> };
type Store = {
  getState(): {
    sceneId: string;
    snapshot: { project: { scenes: Record<string, { title: string; steps: Step[]; graph_pos: unknown }> } };
    mutateProject(f: (p: never) => unknown): void;
  };
};

const store = (page: Page) => page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState().sceneId);
async function steps(page: Page): Promise<Step[]> {
  return page.evaluate(() => {
    const state = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
    return state.snapshot.project.scenes[state.sceneId].steps;
  });
}
const lines = async (page: Page) => (await steps(page)).filter((step) => step.type === "line");

/** A scene with one line by Anna, then a choice, in the given language. */
async function openScene(page: Page, { locale = "en", text = "One two three" } = {}) {
  await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
  await page.goto("/");
  await page.getByRole("button", { name: locale === "ru" ? "Открыть демо-проект" : "Open demo project" }).click();
  await page.waitForFunction(() => Boolean((window as unknown as { __VN_EDITOR_STORE__?: Store }).__VN_EDITOR_STORE__?.getState().sceneId));
  await store(page);
  await page.evaluate((line) => {
    const { sceneId, mutateProject } = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
    mutateProject((project: never) => {
      const all = project as unknown as { scenes: Record<string, { steps: Step[] }> };
      const others = Object.keys(all.scenes).filter((id) => id !== sceneId);
      const backgrounds = all.scenes[sceneId].steps.filter((step) => step.type === "background").slice(0, 1);
      return {
        ...all,
        scenes: {
          ...all.scenes,
          [sceneId]: {
            ...all.scenes[sceneId],
            steps: [
              ...backgrounds,
              { type: "line", id: "one", speaker: "anna", text: line },
              { type: "choice", id: "ask", options: [{ label: "Stay", then: "continue" }, { label: "Climb down", then: { goto: others[0] } }] },
              { type: "line", id: "after", text: "After." },
            ],
          },
        },
      };
    });
  }, text);
  const stage = page.getByTestId("story-stage");
  await page.getByTestId("moment-0").click();
  await expect(stage).toHaveAttribute("data-stage-mode", "live", { timeout: 30_000 });
  await expect(page.locator('[data-stage-item="game.dialogue.text"]')).toBeAttached();
  return stage;
}

async function typeInLine(page: Page) {
  await page.locator('[data-stage-item="game.dialogue.text"]').focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("stage-text")).toHaveAttribute("data-ready", "true");
  return page.locator(".stage-text-field");
}

const frame = (page: Page) => page.frameLocator("iframe:not([hidden])").first();

for (const locale of ["en", "ru"] as const) {
  test(`type in a line where the player reads it, then undo (${locale})`, async ({ page }) => {
    await openScene(page, { locale });
    const field = await typeInLine(page);
    await expect(field).toHaveText("One two three");
    await expect(page.getByTestId("stage-caret")).toBeVisible();
    await page.keyboard.type(" four");
    await expect.poll(async () => (await lines(page))[0].text).toBe("One two three four");
    // One history for the stage and the panel: Ctrl+Z in the field undoes the typing.
    await page.keyboard.press("Control+z");
    await expect.poll(async () => (await lines(page))[0].text).toBe("One two three");
    await expect(field).toHaveText("One two three");
    await expect(field).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("stage-text")).toHaveCount(0);
  });

  test(`a line whose font can't be loaded is typed in the panel (${locale})`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("vn-mock-broken-font", "1"));
    await openScene(page, { locale });
    await page.locator('[data-stage-item="game.dialogue.text"]').focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("stage-note")).toContainText(locale === "ru" ? "Шрифт игры не удалось загрузить" : "The game's font couldn't be loaded");
    await expect(page.locator(".v2-panel textarea").first()).toBeFocused();
    await expect(page.getByTestId("stage-text")).toHaveCount(0);
  });

}

test("bold a word on the stage and see it in the player", async ({ page }) => {
  await openScene(page);
  await typeInLine(page);
  await page.keyboard.press("Home");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");
  const bar = page.getByTestId("stage-format-bar");
  await bar.getByRole("button", { name: "Bold" }).click();
  await expect.poll(async () => (await lines(page))[0].text).toBe("{b}One{/b} two three");
  await expect(bar.getByRole("button", { name: "Bold" })).toHaveAttribute("aria-pressed", "true");
  // Formatting, never code: the field shows letters only.
  await expect(page.locator(".stage-text-field")).toHaveText("One two three");
  const line = page.locator(".stage-text-field");
  await expect(line.locator("span").first()).toHaveCSS("text-shadow", /px/);
  // The bar and its "More" never cover the line being typed.
  await bar.getByRole("button", { name: "More" }).click();
  const field = (await line.boundingBox())!;
  for (const part of [bar, page.getByTestId("stage-format-more")]) {
    const box = (await part.boundingBox())!;
    const apart = box.y + box.height <= field.y || box.y >= field.y + field.height || box.x + box.width <= field.x || box.x >= field.x + field.width;
    expect(apart).toBe(true);
  }
  await bar.getByRole("button", { name: "More" }).click();
  // Pointing at the bar points at nothing on the stage under it.
  await bar.hover();
  await expect(page.getByTestId("stage-hover")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("stage-text")).toHaveCount(0);
  const bold = frame(page).locator("#still-line .rich-run").first();
  await expect(bold).toHaveText("One");
  await expect(bold).toHaveCSS("font-weight", "700");
  // The same control is in the panel.
  await expect(page.getByTestId("stage-format-panel").getByRole("button", { name: "Bold" })).toHaveAttribute("aria-pressed", "mixed");
});

test("Ctrl+B with a Russian layout key code bolds and unbolds the selected words on the stage line", async ({ page }) => {
  await openScene(page);
  await typeInLine(page);
  await page.keyboard.press("Home");
  for (let i = 0; i < 3; i += 1) await page.keyboard.press("Shift+ArrowRight");
  const pressRu = () => page.evaluate(() => {
    (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent("keydown", {
      key: "и", code: "KeyB", ctrlKey: true, bubbles: true, cancelable: true,
    }));
  });
  await pressRu();
  await expect.poll(async () => (await lines(page))[0].text).toBe("{b}One{/b} two three");
  await expect(page.locator(".stage-text-field")).toHaveText("One two three");
  await pressRu();
  await expect.poll(async () => (await lines(page))[0].text).toBe("One two three");
});

test("Enter makes the next line by the same speaker; Shift+Enter breaks the line", async ({ page }) => {
  await openScene(page);
  await typeInLine(page);
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("x");
  await expect.poll(async () => (await lines(page))[0].text).toBe("One two three\nx");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  for (let i = 0; i < 6; i += 1) await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await lines(page)).map((step) => [step.speaker, step.text])).toEqual([
    ["anna", "One two"],
    ["anna", "three"],
    [undefined, "After."],
  ]);
  // Typing goes on in the new line, from its start.
  await expect(page.getByTestId("stage-text")).toHaveAttribute("data-ready", "true");
  await expect(page.locator(".stage-text-field")).toHaveText("three");
  await page.keyboard.type("and ");
  await expect.poll(async () => (await lines(page))[1].text).toBe("and three");
});

for (const locale of ["en", "ru"] as const) test(`the speaker is changed on the name plate (${locale})`, async ({ page }) => {
  // No speaker is called plainly "Narrator" / «Рассказчик», on one line, in both lists.
  const narrator = locale === "ru" ? "Рассказчик" : "Narrator";
  await openScene(page, { locale });
  await typeInLine(page);
  await page.getByTestId("stage-speaker").click();
  const option = page.getByTestId("stage-speaker-menu").getByRole("option", { name: narrator, exact: true });
  await expect(option).toHaveText(narrator);
  await option.click();
  await expect.poll(async () => (await lines(page))[0].speaker).toBeUndefined();
  await expect(page.getByTestId("stage-panel-speaker")).toHaveValue("");
  await expect(page.getByTestId("stage-panel-speaker").locator('option[value=""]')).toHaveText(narrator);
  // Narration has no name plate and nothing to click for it on the stage:
  // the panel's speaker list changes it back.
  await expect(page.getByTestId("stage-speaker")).toHaveCount(0);
  await page.getByTestId("stage-panel-speaker").selectOption("anna");
  await expect.poll(async () => (await lines(page))[0].speaker).toBe("anna");
  await expect(page.getByTestId("stage-speaker")).toHaveCount(1);
});

test("Delete removes the selected line, with Undo", async ({ page }) => {
  await openScene(page);
  await page.locator('[data-stage-item="game.dialogue.text"]').focus();
  await page.keyboard.press("Delete");
  await expect.poll(async () => (await lines(page)).length).toBe(1);
  await page.getByTestId("stage-note").getByRole("button", { name: "Undo" }).click();
  await expect.poll(async () => (await lines(page)).length).toBe(2);
});

/** The answer being typed on its button (the editor's own box when the
 * player can't measure answers). */
const LONG_EN = " here on the roof a little longer, looking at the lights of the town below, and say nothing at all until the wind turns cold and the last train has gone by; stay here on the roof a little longer, looking at the lights of the town below, and say nothing at all until the wind turns cold and the last train has gone by";
const LONG_RU = ", Остаться ещё немного на крыше, смотреть на огни города внизу и ничего не говорить, пока ветер не станет холодным и не пройдёт последний поезд; остаться ещё немного на крыше, смотреть на огни города внизу и ничего не говорить, пока ветер не станет холодным и не пройдёт последний поезд";
const answerText = (page: Page) => page.locator('[data-testid="stage-answer-text"][data-ready] .stage-text-field');

async function openChoice(page: Page) {
  await page.getByTestId("moment-1").click();
  await expect(page.locator('[data-stage-item="game.choice.1"]')).toBeAttached({ timeout: 15_000 });
}

test("answers are typed on their buttons; Enter adds one", async ({ page }) => {
  await openScene(page);
  await openChoice(page);
  const button = (await page.locator('[data-stage-item="game.choice.0"]').boundingBox())!;
  await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
  const field = answerText(page);
  await expect(field).toBeFocused();
  await expect(field).toHaveText("Stay");
  await page.keyboard.type(" a bit");
  const options = async () => (await steps(page)).find((step) => step.id === "ask")!.options!;
  await expect.poll(async () => (await options()).map((option) => option.label)).toEqual(["Stay a bit", "Climb down"]);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await options()).length).toBe(3);
  await expect(answerText(page)).toBeFocused();
  await expect(answerText(page)).toHaveText("");
  await page.keyboard.type("Wait");
  await expect.poll(async () => (await options()).map((option) => option.label)).toEqual(["Stay a bit", "Wait", "Climb down"]);
  await page.keyboard.press("Alt+ArrowUp");
  await expect.poll(async () => (await options()).map((option) => option.label)).toEqual(["Wait", "Stay a bit", "Climb down"]);
  await expect(page.getByTestId("stage-destination-0")).toContainText("Continue here");
});

test("markup in an answer label is styled on the choice button, not shown as tags", async ({ page }) => {
  await openScene(page);
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__;
    const { sceneId, mutateProject } = store.getState() as unknown as {
      sceneId: string;
      mutateProject: (edit: (project: any) => unknown) => void;
    };
    mutateProject((project) => ({
      ...project,
      scenes: {
        ...project.scenes,
        [sceneId]: {
          ...project.scenes[sceneId],
          steps: project.scenes[sceneId].steps.map((step: any) =>
            step.id === "ask"
              ? { ...step, options: step.options.map((option: any, index: number) => (index === 0 ? { ...option, label: "{b}Stay{/b}" } : option)) }
              : step,
          ),
        },
      },
    }));
  });
  await openChoice(page);
  const choices = frame(page).locator("#still-choices");
  const run = choices.locator(".rich-run").first();
  await expect(run).toHaveText("Stay");
  await expect(run).toHaveCSS("font-weight", "700");
  await expect(choices).not.toContainText("{b}");
});

test("New scene from an answer links it, offers to open it, and the Map shows the arrow", async ({ page }) => {
  await openScene(page);
  await openChoice(page);
  await page.getByTestId("stage-destination-1").getByRole("button").click();
  await page.getByTestId("stage-new-scene").click();
  await expect(page.getByTestId("stage-note")).toContainText("Scene “Climb down” made and linked.");
  const made = await page.evaluate(() => {
    const { snapshot, sceneId } = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
    const choice = snapshot.project.scenes[sceneId].steps.find((step) => step.id === "ask")!;
    const to = (choice.options![1].then as { goto: string }).goto;
    return { to, title: snapshot.project.scenes[to]?.title };
  });
  expect(made.title).toBe("Climb down");
  await expect(page.getByTestId("stage-destination-1")).toContainText("Climb down");
  await page.locator(".rail").getByRole("button", { name: "Map", exact: true }).click();
  await expect(page.getByTestId(`scene-node-${made.to}`)).toBeVisible();
  await expect(page.locator(".graph-edge-label", { hasText: "Climb down" })).toHaveCount(1);
});

test("New scene in Russian, and Open goes there", async ({ page }) => {
  await openScene(page, { locale: "ru" });
  await openChoice(page);
  await page.getByTestId("stage-destination-0").getByRole("button").click();
  await page.getByTestId("stage-new-scene").click();
  await expect(page.getByTestId("stage-note")).toContainText("Сцена «Stay» создана и связана.");
  await page.getByTestId("stage-note").getByRole("button", { name: "Открыть" }).click();
  await expect(page.getByLabel("Название сцены")).toHaveValue("Stay");
});

test("the bar sits over the selected words; without words only the pause works; speed has names", async ({ page }) => {
  const stage = await openScene(page, { text: "One two three four five six seven" });
  await typeInLine(page);
  const bar = page.getByTestId("stage-format-bar");
  // Only a caret: the buttons that need words are greyed out, the pause is not.
  await expect(bar.getByRole("button", { name: "Bold" })).toBeDisabled();
  await expect(bar.getByRole("button", { name: "Bold" })).toHaveAttribute("aria-pressed", "false");
  await bar.getByRole("button", { name: "More" }).click();
  const more = page.getByTestId("stage-format-more");
  await expect(more.getByRole("radio", { name: "Fast", exact: true })).toBeDisabled();
  await expect(more.getByRole("slider", { name: "Pause before the next word" })).toBeEnabled();
  await bar.getByRole("button", { name: "More" }).click();
  // Select "seven" at the end: the bar moves over it and stays in the stage.
  await page.keyboard.press("End");
  for (let i = 0; i < 5; i += 1) await page.keyboard.press("Shift+ArrowLeft");
  await expect(bar.getByRole("button", { name: "Bold" })).toBeEnabled();
  const range = await page.evaluate(() => {
    const box = window.getSelection()!.getRangeAt(0).getBoundingClientRect();
    return { x: box.x + box.width / 2 };
  });
  const area = (await stage.boundingBox())!;
  await expect.poll(async () => {
    const box = (await bar.boundingBox())!;
    const inside = box.x >= area.x && box.x + box.width <= area.x + area.width;
    const centred = Math.abs(box.x + box.width / 2 - range.x) < 2 || box.x + box.width >= area.x + area.width - 8;
    return inside && centred;
  }).toBe(true);
  await bar.getByRole("button", { name: "More" }).click();
  await more.getByRole("radio", { name: "Fast", exact: true }).click();
  await expect.poll(async () => (await lines(page))[0].text).toBe("One two three four five six {speed=2}seven{/speed}");
  await expect(more.getByRole("radio", { name: "Fast", exact: true })).toHaveAttribute("aria-checked", "true");
  await more.getByRole("radio", { name: "Shake" }).click();
  await more.getByRole("radio", { name: "Strong" }).click();
  await expect.poll(async () => (await lines(page))[0].text).toContain("{shake=16}");
  // In the panel too, each set of steps is one full-width row.
  const panel = page.getByTestId("stage-format-panel");
  for (const group of ["Typing speed", "Letters move", "Strength"]) {
    const tops = await panel.getByRole("radiogroup", { name: group }).getByRole("radio").evaluateAll((radios) => radios.map((radio) => Math.round(radio.getBoundingClientRect().top)));
    expect(new Set(tops).size).toBe(1);
  }
  // A long name wraps inside its segment; the letters keep their size.
  await expect(panel.getByRole("radio", { name: "Very fast" })).toHaveCSS("font-size", "12px");
  // ...and no name is cut off.
  const cut = await panel.getByRole("radio").evaluateAll((radios) => radios.filter((radio) => radio.scrollWidth > radio.clientWidth + 1).map((radio) => radio.textContent));
  expect(cut).toEqual([]);
});

test("the last answer stays; answers are reordered by dragging in the panel", async ({ page }) => {
  await openScene(page);
  await openChoice(page);
  const options = async () => (await steps(page)).find((step) => step.id === "ask")!.options!.map((option) => option.label);
  // A selected answer shows the choice in the panel.
  await page.locator('[data-stage-item="game.choice.0"]').focus();
  await expect(page.getByTestId("stage-inspector")).toHaveAttribute("data-choice", "step");
  await page.getByTestId("stage-answer-grip-1").dragTo(page.getByTestId("stage-panel-answer-0"));
  await expect.poll(options).toEqual(["Climb down", "Stay"]);
  await page.getByTestId("stage-panel-answer-1").getByRole("button", { name: "Remove answer" }).click();
  await expect.poll(options).toEqual(["Climb down"]);
  const remove = page.getByTestId("stage-panel-answer-0").getByRole("button", { name: "Remove answer" });
  await expect(remove).toBeDisabled();
  // One answer is a legit "click to go on": a quiet hint, not an error (#ns9fqdp9).
  await expect(page.getByTestId("stage-one-answer")).toHaveText("Only one answer: the player just clicks it. Add a second one to give a choice.");
  await expect(page.getByTestId("stage-inspector")).not.toContainText("A choice needs at least one answer.");
  // On the stage too: Backspace on the empty last answer keeps it.
  const button = (await page.locator('[data-stage-item="game.choice.0"]').boundingBox())!;
  await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
  await expect(answerText(page)).toBeFocused();
  for (let i = 0; i < 12; i += 1) await page.keyboard.press("Backspace");
  await expect(answerText(page)).toHaveText("");
  await page.keyboard.press("Backspace");
  await expect(page.getByTestId("stage-note")).toContainText("A choice needs at least one answer.");
  await expect.poll(async () => (await options()).length).toBe(1);
});

test("an ADV line keeps the player's quotes around the field, outside the typed words", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("vn-mock-adv-quotes", "1"));
  await openScene(page);
  const field = await typeInLine(page);
  await expect(field).toHaveText("One two three");
  const quotes = await field.evaluate((node) => {
    // Each quote is drawn with the word it touches, so no row breaks between them.
    const content = (word: string, side: string) => getComputedStyle(node.querySelector(word)!, side).content;
    return [content("stage-word[data-first]", "::before"), content("stage-word[data-last]", "::after")];
  });
  expect(quotes).toEqual(['"«"', '"»"']);
  // The first letter of the field sits on the player's first letter, after its quote.
  const editor = await field.evaluate((node) => {
    const range = document.createRange();
    range.setStart(node.firstChild!.firstChild!, 0);
    range.setEnd(node.firstChild!.firstChild!, 1);
    return range.getBoundingClientRect().left;
  });
  const frameBox = (await page.locator("iframe:not([hidden])").first().boundingBox())!;
  const player = await frame(page).locator("#still-line .still-text").evaluate((node) => {
    const range = document.createRange();
    const text = node.childNodes[1];
    range.setStart(text.firstChild ?? text, 0);
    range.setEnd(text.firstChild ?? text, 1);
    return range.getBoundingClientRect().left;
  });
  expect(Math.abs(editor - (frameBox.x + player))).toBeLessThan(1);
  await page.keyboard.press("Home");
  await page.keyboard.type("Oh. ");
  await expect.poll(async () => (await lines(page))[0].text).toBe("Oh. One two three");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("stage-text")).toHaveCount(0);
});

/** Left edge of the first letter of an element's text, in page pixels. */
async function firstLetterLeft(node: import("@playwright/test").Locator) {
  return node.evaluate((element) => {
    const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const text = walker.nextNode()!;
    const range = element.ownerDocument.createRange();
    range.setStart(text, 0);
    range.setEnd(text, 1);
    return range.getBoundingClientRect().left;
  });
}

for (const locale of ["en", "ru"] as const) {
  test(`an answer is typed on the game's own button, in its font and colour, then undone (${locale})`, async ({ page }) => {
    await openScene(page, { locale });
    await openChoice(page);
    const button = (await page.locator('[data-stage-item="game.choice.0"]').boundingBox())!;
    await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
    const field = answerText(page);
    await expect(field).toBeFocused();
    await expect(field).toHaveText("Stay");
    await expect(page.getByTestId("stage-answer-field")).toHaveCount(0);
    // The button's own colour, and the player's font (loaded from its bytes).
    await expect(field).toHaveCSS("color", "rgb(255, 227, 176)");
    expect(await field.evaluate((node) => getComputedStyle(node).fontFamily)).toMatch(/^"?vn-stage-/);
    // The button stays; only its words give way to the field, which sits on them.
    const player = frame(page).locator("#still-choices > div").first();
    await expect(player).toBeVisible();
    await expect(player.locator(".choice-label")).toHaveCSS("visibility", "hidden");
    const frameBox = (await page.locator("iframe:not([hidden])").first().boundingBox())!;
    const under = await firstLetterLeft(player.locator(".choice-label"));
    expect(Math.abs((await firstLetterLeft(field)) - (frameBox.x + under))).toBeLessThan(1);
    await page.keyboard.type("!");
    const label = async () => (await steps(page)).find((step) => step.id === "ask")!.options![0].label;
    await expect.poll(label).toBe("Stay!");
    // One history: Ctrl+Z in the field undoes the typing.
    await page.keyboard.press("Control+z");
    await expect.poll(label).toBe("Stay");
    await expect(field).toHaveText("Stay");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("stage-answer-text")).toHaveCount(0);
    await expect(player.locator(".choice-label")).toHaveCSS("visibility", "visible");
    // No jump: the player's words are where the field's were. Polled: the
    // player redraws the buttons when their words show again, and a letter
    // read before the new button is laid out sits at 0.
    await expect.poll(async () => Math.abs((await firstLetterLeft(player.locator(".choice-label"))) - under)).toBeLessThan(0.5);
  });
}

test("a new answer starts with its caret in the middle of its empty button", async ({ page }) => {
  await openScene(page);
  await openChoice(page);
  const first = (await page.locator('[data-stage-item="game.choice.0"]').boundingBox())!;
  await page.mouse.click(first.x + first.width / 2, first.y + first.height / 2);
  await expect(answerText(page)).toHaveText("Stay");
  const count = (await steps(page)).find((step) => step.id === "ask")!.options!.length;
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await steps(page)).find((step) => step.id === "ask")!.options!.length).toBe(count + 1);
  const field = answerText(page);
  await expect(field).toHaveText("");
  await expect(field).toBeFocused();
  // Enter puts the new answer right after the one being typed.
  const button = (await page.locator('[data-stage-item="game.choice.1"]').boundingBox())!;
  const caret = page.getByTestId("stage-caret");
  await expect(caret).toBeVisible();
  const at = (await caret.boundingBox())!;
  // No hint text inside the button, and the caret is where the first letter will go.
  expect(Math.abs(at.x + at.width / 2 - (button.x + button.width / 2))).toBeLessThan(2);
  expect(Math.abs(at.y + at.height / 2 - (button.y + button.height / 2))).toBeLessThan(2);
});

test("an answer left empty goes when typing stops, with Undo; the last one stays", async ({ page }) => {
  await openScene(page);
  await openChoice(page);
  const labels = async () => (await steps(page)).find((step) => step.id === "ask")!.options!.map((option) => option.label);
  const first = (await page.locator('[data-stage-item="game.choice.0"]').boundingBox())!;
  await page.mouse.click(first.x + first.width / 2, first.y + first.height / 2);
  await expect(answerText(page)).toHaveText("Stay");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await expect.poll(labels).toEqual(["Stay", "", "Climb down"]);
  await expect(answerText(page)).toHaveText("");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("stage-answer-text")).toHaveCount(0);
  await expect.poll(labels).toEqual(["Stay", "Climb down"]);
  await page.getByTestId("stage-note").getByRole("button", { name: "Undo" }).click();
  await expect.poll(labels).toEqual(["Stay", "", "Climb down"]);
  // A choice with one answer keeps it, even emptied.
  await page.keyboard.press("Escape");
  await page.getByTestId("stage-panel-answer-1").getByRole("button", { name: "Remove answer" }).click();
  await page.getByTestId("stage-panel-answer-1").getByRole("button", { name: "Remove answer" }).click();
  await expect.poll(labels).toEqual(["Stay"]);
  await page.locator('[data-stage-item="game.choice.0"]').focus();
  await page.keyboard.press("Enter");
  await expect(answerText(page)).toBeFocused();
  for (let i = 0; i < 4; i += 1) await page.keyboard.press("Backspace");
  await expect.poll(labels).toEqual([""]);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("stage-answer-text")).toHaveCount(0);
  expect(await labels()).toEqual([""]);
});

for (const locale of ["en", "ru"] as const) {
  test(`an answer too long for its button is flagged in the panel and on its tag, and shortening it clears that (${locale})`, async ({ page }) => {
    // A template from before the buttons grew.
    await page.addInitScript(() => localStorage.setItem("vn-mock-fixed-choices", "1"));
    await openScene(page, { locale });
    await openChoice(page);
    const spills = locale === "ru" ? "Не помещается на кнопке" : "Doesn't fit on the button";
    const note = page.getByTestId("stage-answer-fit-0");
    const mark = page.getByTestId("stage-answer-spills-0");
    const button = (await page.locator('[data-stage-item="game.choice.0"]').boundingBox())!;
    await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
    await expect(answerText(page)).toBeFocused();
    await expect(note).toHaveCount(0);
    await page.keyboard.press("End");
    await page.keyboard.insertText(locale === "ru" ? LONG_RU : LONG_EN);
    // After the player measured it: a line under the answer in the panel, a mark on its tag.
    await expect(note).toContainText(spills);
    await expect(note).toContainText(locale === "ru" ? "Сократите ответ" : "Shorten it");
    await expect(mark).toHaveAttribute("aria-label", spills);
    await expect(mark).toHaveAttribute("title", spills);
    await expect(page.getByTestId("stage-destination-0").getByRole("button")).toHaveAccessibleName(new RegExp(spills));
    await expect(page.getByTestId("stage-answer-spills-1")).toHaveCount(0);
    // Shorter again: both go.
    await page.keyboard.press("Control+a");
    await page.keyboard.insertText(locale === "ru" ? "Остаться" : "Stay");
    await expect(note).toHaveCount(0);
    await expect(mark).toHaveCount(0);
  });
}

for (const locale of ["en", "ru"] as const) {
  test(`a button grows to a long answer, and only a choice too long for the screen is flagged (${locale})`, async ({ page }) => {
    await openScene(page, { locale });
    await openChoice(page);
    const first = page.locator('[data-stage-item="game.choice.0"]');
    const second = page.locator('[data-stage-item="game.choice.1"]');
    const before = (await first.boundingBox())!;
    await page.mouse.click(before.x + before.width / 2, before.y + before.height / 2);
    await expect(answerText(page)).toBeFocused();
    await page.keyboard.press("End");
    await page.keyboard.insertText(locale === "ru" ? LONG_RU : LONG_EN);
    // The frame follows the taller button, and the next one makes room.
    await expect.poll(async () => (await first.boundingBox())!.height).toBeGreaterThan(before.height * 1.3);
    await expect.poll(async () => (await second.boundingBox())!.y - (await first.boundingBox())!.y - (await first.boundingBox())!.height).toBeGreaterThan(0);
    const crowded = page.getByTestId("stage-answers-crowded");
    await expect(page.getByTestId("stage-inspector")).toHaveAttribute("data-fit-checked", "");
    await expect(page.getByTestId("stage-answer-fit-0")).toHaveCount(0);
    await expect(crowded).toHaveCount(0);

    // Eight such answers: the player had to make all letters smaller.
    const fill = (count: number, label: string) =>
      page.evaluate(({ count, label }) => {
        const { sceneId, mutateProject } = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
        mutateProject((project: never) => {
          const all = project as unknown as { scenes: Record<string, { steps: Step[] }> };
          const options = Array.from({ length: count }, () => ({ label, then: "continue" }));
          const steps = all.scenes[sceneId].steps.map((step) => (step.id === "ask" ? { ...step, options } : step));
          return { ...all, scenes: { ...all.scenes, [sceneId]: { ...all.scenes[sceneId], steps } } };
        });
      }, { count, label });
    await page.keyboard.press("Escape");
    await fill(8, locale === "ru" ? LONG_RU.slice(2) : LONG_EN.trim());
    await expect(crowded).toContainText(locale === "ru" ? "Ответы не помещаются на экране: текст уменьшен" : "The answers don't fit on the screen, so the text was made smaller");
    await expect(page.locator('[data-testid^="stage-answer-fit-"]')).toHaveCount(0);
    await fill(2, "Stay");
    await expect(crowded).toHaveCount(0);
  });
}

test("the warning's link opens All settings on the answer buttons' size", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("vn-mock-fixed-choices", "1"));
  await openScene(page);
  await openChoice(page);
  const button = (await page.locator('[data-stage-item="game.choice.0"]').boundingBox())!;
  await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
  await expect(answerText(page)).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.insertText(LONG_EN);
  await page.keyboard.press("Escape");
  await page.getByTestId("stage-answer-fit-0").getByRole("button", { name: "Answer buttons in All settings" }).click();
  await expect(page.getByTestId("v2-all-settings")).toBeVisible();
  await expect(page.locator('.v2-all-settings [data-setting-path="choices.height"].issue-focus')).toBeVisible();
  // The game preview shows a choice: the buttons being resized.
  await expect(page.getByTestId("show-with-choice")).toHaveClass(/\bactive\b/);
  // The answer buttons are the selected element on Screens (entering Screens
  // drops the stage's selection first, #bv6e5jhp).
  await expect.poll(() => page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { visualSelectedId: string | null } } }).__VN_EDITOR_STORE__.getState().visualSelectedId)).toBe("game.choices");
});

test("a player that can't measure answers flags nothing", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("vn-mock-old-choices", "1"));
  await openScene(page);
  await openChoice(page);
  await page.evaluate((label) => {
    const { sceneId, mutateProject } = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
    mutateProject((project: never) => {
      const all = project as unknown as { scenes: Record<string, { steps: Step[] }> };
      const steps = all.scenes[sceneId].steps.map((step) => (step.id === "ask" ? { ...step, options: [{ label, then: "continue" }, ...step.options!.slice(1)] } : step));
      return { ...all, scenes: { ...all.scenes, [sceneId]: { ...all.scenes[sceneId], steps } } };
    });
  }, LONG_EN);
  await page.locator('[data-stage-item="game.choice.0"]').focus();
  await expect(page.getByTestId("stage-inspector")).toHaveAttribute("data-choice", "step");
  // The player said it can't measure answers: checked at once, nothing flagged.
  await expect(page.getByTestId("stage-inspector")).toHaveAttribute("data-fit-checked", "", { timeout: 2_000 });
  await expect(page.getByTestId("stage-answer-fit-0")).toHaveCount(0);
  await expect(page.getByTestId("stage-answer-spills-0")).toHaveCount(0);
});

test("a player that can't measure answers gets the editor's own box", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("vn-mock-old-choices", "1"));
  await openScene(page);
  await openChoice(page);
  const button = (await page.locator('[data-stage-item="game.choice.0"]').boundingBox())!;
  await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
  const box = page.getByTestId("stage-answer-field");
  // It says up front that it can't: the box comes at once, not after a 5 s wait.
  await expect(box).toBeFocused({ timeout: 2_000 });
  await expect(box).toHaveValue("Stay");
  await page.keyboard.type("!");
  await expect.poll(async () => (await steps(page)).find((step) => step.id === "ask")!.options![0].label).toBe("Stay!");
  await expect(frame(page).locator("#still-choices .choice-label").first()).toHaveCSS("visibility", "visible");
});
