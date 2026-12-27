import { expect, test, type Page } from "@playwright/test";

// Fixes from the QA walk of story editing on the stage (wiki
// `reports/qa-stage-editing`, task #ffw8qwxa). Each test names its finding.

type Step = { id: string; type: string; speaker?: string; text?: string; options?: Array<{ label: string; then: unknown }> };
type Scene = { title: string; steps: Step[]; exit: { type: string; options?: Array<{ text: string; goto: string }> } };
type Store = {
  getState(): {
    sceneId: string;
    visualSelectedId: string | null;
    snapshot: { project: { scenes: Record<string, Scene> } };
    mutateProject(f: (p: never) => unknown): void;
  };
};

const state = (page: Page) => page.evaluate(() => {
  const { sceneId, visualSelectedId } = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
  return { sceneId, visualSelectedId };
});
async function scene(page: Page): Promise<Scene> {
  return page.evaluate(() => {
    const current = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
    return current.snapshot.project.scenes[current.sceneId];
  });
}

const RU = { open: "Открыть демо-проект" };

async function openDemo(page: Page, locale: "en" | "ru") {
  await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
  await page.goto("/");
  await page.getByRole("button", { name: locale === "ru" ? RU.open : "Open demo project" }).click();
  await page.waitForFunction(() => Boolean((window as unknown as { __VN_EDITOR_STORE__?: Store }).__VN_EDITOR_STORE__?.getState().sceneId));
}

/** The demo's first scene as: a line by Anna, a choice, a line. */
async function openScene(page: Page, locale: "en" | "ru" = "en") {
  await openDemo(page, locale);
  await page.evaluate(() => {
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
              { type: "line", id: "one", speaker: "anna", text: "One two three" },
              { type: "choice", id: "ask", options: [{ label: "Stay", then: "continue" }, { label: "Climb down", then: { goto: others[0] } }] },
              { type: "line", id: "after", text: "After." },
            ],
          },
        },
      };
    });
  });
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
  await expect(page.getByTestId("stage-format-bar")).toBeVisible();
}

/** Nothing of the typing is left on the stage. */
async function typingGone(page: Page) {
  await expect(page.getByTestId("stage-text")).toHaveCount(0);
  await expect(page.getByTestId("stage-format-bar")).toHaveCount(0);
  await expect(page.getByTestId("stage-format-more")).toHaveCount(0);
}

for (const locale of ["en", "ru"] as const) {
  test(`F1: the typing field and its bar close when the line is left (${locale})`, async ({ page }) => {
    const stage = await openScene(page, locale);
    const box = (await stage.boundingBox())!;

    // A click on the background.
    await typeInLine(page);
    await page.getByTestId("stage-format-bar").locator(".stage-format-more").click();
    await expect(page.getByTestId("stage-format-more")).toBeVisible();
    await page.mouse.click(box.x + box.width * 0.04, box.y + box.height * 0.06);
    await typingGone(page);
    expect((await state(page)).visualSelectedId).not.toBe("game.dialogue.text");

    // Esc from the bar (focus on its font list): the field goes with the selection.
    await typeInLine(page);
    await page.getByTestId("stage-format-bar").locator("select").focus();
    await page.keyboard.press("Escape");
    await typingGone(page);

    // Another moment: the old words don't float over its answers.
    await typeInLine(page);
    await page.getByTestId("moment-1").click();
    await typingGone(page);
    await expect(page.locator('[data-stage-item="game.choice.1"]')).toBeAttached({ timeout: 15_000 });
    // The answer's destination menu is free to use.
    await page.getByTestId("stage-destination-1").getByRole("button").click();
    await expect(page.getByTestId("stage-new-scene")).toBeVisible();
    await page.keyboard.press("Escape");

    // Another item selected while typing.
    await page.getByTestId("moment-0").click();
    await expect(page.locator('[data-stage-item="game.dialogue.text"]')).toBeAttached();
    await typeInLine(page);
    await page.locator('[data-stage-item="game.background"]').focus();
    await typingGone(page);
    expect((await state(page)).visualSelectedId).toBe("game.background");
  });

  test(`F1: Play closes typing and drops the line's outline (${locale})`, async ({ page }) => {
    await openScene(page, locale);
    await typeInLine(page);
    await page.getByTestId("preview-play-transition").click();
    await typingGone(page);
    await expect(page.getByTestId("stage-selected")).toHaveCount(0);
    // Play from here, too.
    await page.getByTestId("moment-0").click();
    await page.locator('[data-stage-item="game.dialogue.text"]').focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("stage-text")).toHaveAttribute("data-ready", "true");
    await page.getByRole("button", { name: locale === "ru" ? "Играть отсюда" : "Play from here" }).click();
    await typingGone(page);
    await expect(page.getByTestId("stage-selected")).toHaveCount(0);
  });
}

const answerText = (page: Page) => page.locator('[data-testid="stage-answer-text"][data-ready] .stage-text-field');

for (const locale of ["en", "ru"] as const) {
  test(`F2: a choice that ends the scene is drawn on the stage and typed there (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    expect((await state(page)).sceneId).toBe("rooftop");
    const stage = page.getByTestId("story-stage");
    // Rooftop's last moment: a sound, then the scene's own choice.
    await page.getByTestId("moment-2").click();
    await expect(stage).toHaveAttribute("data-stage-mode", "live", { timeout: 30_000 });
    const first = page.locator('[data-stage-item="game.choice.0"]');
    await expect(first).toBeAttached({ timeout: 15_000 });
    await expect(page.locator('[data-stage-item="game.choice.1"]')).toBeAttached();
    await expect(page.getByTestId("stage-destination-0")).toContainText("Talking with Anna");
    const button = (await first.boundingBox())!;
    await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
    await expect(answerText(page)).toBeFocused();
    await expect(answerText(page)).toHaveText("Say hello");
    await page.keyboard.type(" again");
    await expect.poll(async () => (await scene(page)).exit.options![0].text).toBe("Say hello again");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("stage-answer-text")).toHaveCount(0);
    // An earlier moment shows no answers.
    await page.getByTestId("moment-1").click();
    await expect(first).toHaveCount(0);
    // ...and its panel isn't the end choice's form left from moment 3.
    await expect(page.locator('[data-testid="stage-inspector"][data-choice]')).toHaveCount(0);
    expect((await state(page)).visualSelectedId ?? "").not.toMatch(/^game\.choice\./);
  });
}

for (const locale of ["en", "ru"] as const) {
  test(`F3: a project opens on moment 1 as its card shows it, character and line (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    const stage = page.getByTestId("story-stage");
    await expect(stage).toHaveAttribute("data-stage-mode", "live", { timeout: 30_000 });
    await expect(page.getByTestId("moment-0")).toHaveClass(/active/);
    // Nothing clicked: Anna and her line are on the stage, ready to click.
    await expect(page.locator('[data-stage-item="game.sprite.anna"]')).toBeAttached({ timeout: 15_000 });
    await expect(page.locator('[data-stage-item="game.dialogue.text"]')).toBeAttached();
    // Another scene opens the same way.
    await page.getByRole("banner").getByLabel(locale === "ru" ? "Сцены" : "Scenes").selectOption("talk");
    await expect(page.getByTestId("moment-0")).toHaveClass(/active/);
    await expect(page.locator('[data-stage-item="game.dialogue.text"]')).toBeAttached({ timeout: 15_000 });
  });
}

const LONG_LINE = "The wind came up from the river and pulled at the washing on the roofs, and somewhere below a radio played a song nobody had asked for. ";

/** The panel's text box is in full view, with its first words showing. */
async function panelBoxInView(page: Page, words: string) {
  const area = page.getByTestId("stage-line-text");
  await expect(area).toBeFocused();
  await expect(area).toBeInViewport({ ratio: 1 });
  const panel = (await page.locator(".v2-panel .content").boundingBox())!;
  const box = (await area.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(panel.y - 1);
  expect(box.y + box.height).toBeLessThanOrEqual(panel.y + panel.height + 1);
  expect(await area.evaluate((node: HTMLTextAreaElement) => node.scrollTop)).toBe(0);
  await expect(area).toHaveValue(new RegExp(`^${words}`));
}

for (const locale of ["en", "ru"] as const) {
  test(`F5: a line longer than a page is typed in the panel, its box in full view (${locale})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openScene(page, locale);
    await page.evaluate((text) => {
      const { sceneId, mutateProject } = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
      mutateProject((project: never) => {
        const all = project as unknown as { scenes: Record<string, { steps: Step[] }> };
        const steps = all.scenes[sceneId].steps.map((step) => (step.id === "one" ? { ...step, text } : step));
        return { ...all, scenes: { ...all.scenes, [sceneId]: { ...all.scenes[sceneId], steps } } };
      });
    }, LONG_LINE.repeat(3));
    await page.locator('[data-stage-item="game.dialogue.text"]').focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("stage-note")).toContainText(locale === "ru" ? "больше одной страницы" : "more than one page");
    await expect(page.getByTestId("stage-text")).toHaveCount(0);
    await panelBoxInView(page, "The wind came up");
    // Why the line is here, and formatting off with the reason.
    await expect(page.getByTestId("stage-line-text-why")).toHaveText(locale === "ru" ? "Реплика длиннее окна диалога — правьте её здесь" : "This line is longer than the box shows; type it here");
    await expect(page.getByTestId("stage-format-as-text")).toBeVisible();
    await expect(page.getByTestId("stage-format-panel").getByRole("button", { name: locale === "ru" ? "Жирный" : "Bold" })).toBeDisabled();
    // At most eight rows: the box scrolls, the panel doesn't grow with it.
    expect(await page.getByTestId("stage-line-text").getAttribute("rows")).toBe("8");
    // ...and the box really is that tall, not one control row.
    const area = page.getByTestId("stage-line-text");
    const lineHeight = await area.evaluate((node) => parseFloat(getComputedStyle(node).lineHeight));
    expect((await area.boundingBox())!.height).toBeGreaterThanOrEqual(lineHeight * 8);
    expect(await area.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
    // One history with the stage.
    await page.keyboard.type("Now ");
    await expect.poll(async () => (await scene(page)).steps.find((step) => step.id === "one")!.text!.startsWith("Now The wind")).toBe(true);
    await page.keyboard.press("Control+z");
    await expect.poll(async () => (await scene(page)).steps.find((step) => step.id === "one")!.text!.startsWith("The wind")).toBe(true);
    // The line stays outlined; clicking it goes back to the box, not a field on the stage.
    await expect(page.getByTestId("stage-selected")).toHaveAttribute("data-stage-id", "game.dialogue.text");
    const line = (await page.locator('[data-stage-item="game.dialogue.text"]').boundingBox())!;
    await page.mouse.click(line.x + 20, line.y + line.height / 2);
    await expect(page.getByTestId("stage-text")).toHaveCount(0);
    await expect(page.getByTestId("stage-line-text")).toBeFocused();
  });

  test(`F5: a line typed past one page on the stage moves to the panel, typing on where it was (${locale})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openScene(page, locale);
    await typeInLine(page);
    await page.keyboard.press("End");
    // Pasted words count like typed ones.
    const pasted = ` ${LONG_LINE.repeat(2)}`;
    await page.evaluate((text) => {
      const data = new DataTransfer();
      data.setData("text/plain", text);
      document.querySelector(".stage-text-field")!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    }, pasted);
    await expect(page.getByTestId("stage-note")).toContainText(locale === "ru" ? "больше одной страницы" : "more than one page");
    await expect(page.getByTestId("stage-text")).toHaveCount(0);
    const area = page.getByTestId("stage-line-text");
    await expect(area).toBeFocused();
    await expect(area).toBeInViewport();
    await expect(area).toHaveValue(new RegExp("^One two three The wind"));
    // QA C1: the cursor stays after the last letter typed, not at the start.
    expect(await area.evaluate((node: HTMLTextAreaElement) => [node.selectionStart, node.selectionEnd, node.value.length])).toEqual(
      Array(3).fill(`One two three${pasted}`.length),
    );
    await page.keyboard.type("Then");
    await expect.poll(async () => (await scene(page)).steps.find((step) => step.id === "one")!.text).toBe(`One two three${pasted}Then`);
  });
}

/** The words the player measured for the line, in the order it answered. */
async function watchMeasures(page: Page) {
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { __measured: string[] }).__measured = seen;
    window.addEventListener("message", (event) => {
      const source = (event.data as { text?: { source?: unknown } } | null)?.text?.source;
      if (typeof source === "string") seen.push(source);
    });
  });
}
const measured = (page: Page, source: string) =>
  page.evaluate((words) => (window as unknown as { __measured: string[] }).__measured.includes(words), source);

/** Whether the player hides its own letters of the line (the field types over them). */
const playerHidesLetters = (page: Page) =>
  page.evaluate(() => new Promise<boolean | null>((resolve) => {
    const frame = document.querySelector<HTMLIFrameElement>("[data-testid=preview-frame]")?.contentWindow;
    if (!frame) return resolve(null);
    const seq = 2_000_000_000 + Math.floor(Math.random() * 1_000_000);
    const listen = (event: MessageEvent) => {
      const data = event.data as { seq?: number; text?: { hidden?: boolean } } | null;
      if (data?.seq !== seq) return;
      window.removeEventListener("message", listen);
      resolve(data.text?.hidden ?? null);
    };
    window.addEventListener("message", listen);
    frame.postMessage({ type: "vn-preview-visual", op: "text", seq }, "*");
  }));

for (const locale of ["en", "ru"] as const) {
  const more = locale === "ru" ? " четыре " : " four ";
  const rest = locale === "ru" ? "пять" : "five";

  test(`C1: a pause after a space keeps the line on the stage and the words in order (${locale})`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await openScene(page, locale);
    await watchMeasures(page);
    await typeInLine(page);
    await page.keyboard.press("End");
    await page.keyboard.type(more);
    // The stage measures the line once it stops changing; the player lays out
    // no letter for the space at the end, and that is not a second page.
    await expect.poll(() => measured(page, `One two three${more}`)).toBe(true);
    await page.keyboard.type(rest);
    await expect.poll(async () => (await scene(page)).steps.find((step) => step.id === "one")!.text).toBe(`One two three${more}${rest}`);
    await expect(page.getByTestId("stage-text")).toHaveCount(1);
    await expect(page.getByTestId("stage-line-text")).toHaveCount(0);
    await expect(page.getByText(locale === "ru" ? "больше одной страницы" : "more than one page")).toHaveCount(0);
  });

  test(`C1b: after typing, the player shows the line's letters again (${locale})`, async ({ page }) => {
    await openScene(page, locale);
    await typeInLine(page);
    await expect.poll(() => playerHidesLetters(page)).toBe(true);
    await page.keyboard.press("End");
    await page.keyboard.type(more);
    await page.keyboard.press("Escape");
    await typingGone(page);
    await expect.poll(() => playerHidesLetters(page)).toBe(false);
    await expect.poll(async () => (await scene(page)).steps.find((step) => step.id === "one")!.text).toBe(`One two three${more}`);
  });

  test(`a preview reloaded while typing keeps the selection, and the new player hides its letters (${locale})`, async ({ page }) => {
    await openScene(page, locale);
    await typeInLine(page);
    // Select the last word.
    await page.keyboard.press("End");
    for (let i = 0; i < "three".length; i += 1) await page.keyboard.press("Shift+ArrowLeft");
    // A failed hot-swap reloads the preview once, into the other slot.
    const preview = page.locator('iframe[data-testid="preview-frame"]');
    const slot = await preview.getAttribute("data-slot");
    await preview.evaluate((frame) => {
      (frame as HTMLIFrameElement).contentWindow!.postMessage({ type: "swap_project", project_json: '{"meta":', theme_json: "null" }, "*");
    });
    await expect(preview).not.toHaveAttribute("data-slot", slot!);
    await expect(page.getByTestId("story-stage")).toHaveAttribute("data-stage-mode", "live");
    await expect(page.getByTestId("stage-text")).toHaveAttribute("data-ready", "true");
    await expect.poll(() => playerHidesLetters(page)).toBe(true);
    await page.keyboard.type(rest);
    await expect.poll(async () => (await scene(page)).steps.find((step) => step.id === "one")!.text).toBe(`One two ${rest}`);
  });
}

test("F5: Edit as text opens the line's words in the panel, Esc closes them", async ({ page }) => {
  await openScene(page, "en");
  await page.locator('[data-stage-item="game.dialogue.text"]').focus();
  await page.getByTestId("stage-edit-as-text").click();
  const area = page.getByTestId("stage-line-text");
  await expect(area).toBeFocused();
  await expect(area).toHaveValue("One two three");
  await page.keyboard.type("{b}Hi{/b} ");
  await expect.poll(async () => (await scene(page)).steps.find((step) => step.id === "one")!.text).toBe("{b}Hi{/b} One two three");
  await page.keyboard.press("Escape");
  await expect(area).toHaveCount(0);
});

for (const locale of ["en", "ru"] as const) {
  test(`F11: Add → Line selects the new line and types there, with a hint (${locale})`, async ({ page }) => {
    await openScene(page, locale);
    // After moment 1 (the line), before the choice.
    await page.getByTestId("moment-add-1").click();
    await page.getByTestId("moment-add-type-line").click();
    await expect(page.getByTestId("stage-text")).toHaveAttribute("data-ready", "true", { timeout: 15_000 });
    await expect(page.getByTestId("stage-type-here")).toHaveText(locale === "ru" ? "Напишите реплику здесь" : "Type the line here");
    await expect(page.locator(".stage-text-field")).toBeFocused();
    expect((await state(page)).visualSelectedId).toBe("game.dialogue.text");
    await page.keyboard.type("Hello");
    await expect(page.getByTestId("stage-type-here")).toHaveCount(0);
    await expect.poll(async () => (await scene(page)).steps.filter((step) => step.type === "line").map((step) => step.text)).toEqual(["One two three", "Hello", "After."]);
    await expect(page.getByTestId("moment-1")).toHaveClass(/active/);
  });

  const RUN = locale === "ru" ? "Бежать" : "Run";
  const CONTINUE = locale === "ru" ? "Продолжить" : "Continue";
  async function addChoice(page: Page) {
    await openScene(page, locale);
    const before = new Set((await scene(page)).steps.map((step) => step.id));
    await page.getByTestId("moment-add-1").click();
    await page.getByTestId("moment-add-type-choice").click();
    await expect.poll(async () => (await scene(page)).steps.filter((step) => !before.has(step.id)).map((step) => step.type)).toEqual(["choice"]);
    await expect.poll(async () => (await state(page)).visualSelectedId, { timeout: 15_000 }).toBe("game.choice.0");
    const field = page.locator('[data-testid="stage-answer-field"], [data-testid="stage-answer-text"] .stage-text-field');
    await expect(field).toBeFocused({ timeout: 15_000 });
    await expect(page.getByTestId("stage-shelf")).toHaveCount(0);
    const added = async () => (await scene(page)).steps.find((step) => !before.has(step.id)) as { options?: { label: string }[] } | undefined;
    return { added, labels: async () => (await added())?.options?.map((option) => option.label) };
  }

  test(`P2-8: Add → Choice selects its first answer's word; typing replaces it, two Undo steps (${locale})`, async ({ page }) => {
    const { added, labels } = await addChoice(page);
    expect(await labels()).toEqual([CONTINUE]);
    await page.keyboard.type(RUN);
    await expect.poll(labels).toEqual([RUN]);
    await page.keyboard.press("Escape");
    await expect(page.locator('[data-testid="stage-answer-field"], [data-testid="stage-answer-text"]')).toHaveCount(0);
    await page.keyboard.press("Control+z");
    await expect.poll(labels).toEqual([CONTINUE]);
    await page.keyboard.press("Control+z");
    await expect.poll(added).toBeUndefined();
  });

  test(`P2-8: Esc on a new choice's answer keeps its word (${locale})`, async ({ page }) => {
    const { labels } = await addChoice(page);
    await page.keyboard.press("Escape");
    await expect(page.locator('[data-testid="stage-answer-field"], [data-testid="stage-answer-text"]')).toHaveCount(0);
    expect(await labels()).toEqual([CONTINUE]);
  });

  test(`P2-8: Enter after a new choice's answer types the next one from empty (${locale})`, async ({ page }) => {
    const { labels } = await addChoice(page);
    await page.keyboard.type(RUN);
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await state(page)).visualSelectedId, { timeout: 15_000 }).toBe("game.choice.1");
    await expect(page.locator('[data-testid="stage-answer-field"], [data-testid="stage-answer-text"] .stage-text-field')).toBeFocused({ timeout: 15_000 });
    await page.keyboard.type("B");
    await expect.poll(labels).toEqual([RUN, "B"]);
  });

  test(`M5: Add → set opens the new step's panel, not the shelf (${locale})`, async ({ page }) => {
    await openScene(page, locale);
    const before = new Set((await scene(page)).steps.map((step) => step.id));
    await page.getByTestId("moment-add-1").click();
    await page.getByTestId("moment-add-type-set").click();
    await expect.poll(async () => (await scene(page)).steps.filter((step) => !before.has(step.id)).map((step) => step.type)).toEqual(["set"]);
    const added = (await scene(page)).steps.find((step) => !before.has(step.id))!;
    await expect(page.getByTestId("stage-inspector")).toHaveAttribute("data-step", added.id);
    await expect(page.getByTestId("stage-shelf")).toHaveCount(0);
  });
}

for (const locale of ["en", "ru"] as const) {
  test(`F21: the strip's footer says which answers lead to a scene (${locale})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openScene(page, locale);
    // "Stay" goes on here; only "Climb down" leaves, for the demo's next scene.
    const next = page.locator('[data-testid^="moment-next-"], [data-testid^="moment-earlier-"]');
    const quoted = locale === "ru" ? "«Climb down»" : "“Climb down”";
    await expect(next.filter({ hasText: quoted })).toHaveCount(1);
    await expect(next.filter({ hasText: quoted })).toHaveText(new RegExp(`${quoted}.* → `));
    await expect(next.filter({ hasText: quoted }).locator(".v2-next-via")).toBeVisible();
    const before = await next.count();
    // A new scene from the other answer names that answer.
    await page.getByTestId("moment-1").click();
    await expect(page.locator('[data-stage-item="game.choice.0"]')).toBeAttached({ timeout: 15_000 });
    await page.getByTestId("stage-destination-0").getByRole("button").click();
    await page.getByTestId("stage-new-scene").click();
    await expect(next).toHaveCount(before + 1);
    await expect(next.filter({ hasText: locale === "ru" ? "«Stay» → Stay" : "“Stay” → Stay" })).toHaveCount(1);
    // A compact window keeps the answers in the button's tooltip.
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(next.filter({ hasText: quoted }).locator(".v2-next-via")).toBeHidden();
    await expect(next.filter({ hasText: quoted })).toHaveAttribute("title", new RegExp(`^${quoted}.* → `));
  });
}

for (const locale of ["en", "ru"] as const) {
  test(`F20: one hint by the shared box while it is pointed at, gone after undo and with the selection (${locale})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openScene(page, locale);
    const box = (await page.locator('[data-stage-item="game.dialogue.box"]').boundingBox())!;
    // Empty space in the box selects the box, in every scene (frame 04).
    await page.mouse.click(box.x + box.width - 30, box.y + box.height - 12);
    await expect.poll(async () => (await state(page)).visualSelectedId).toBe("game.dialogue.box");
    const root = page.getByTestId("visual-drag-root");
    const hint = page.getByTestId("visual-drag-hint");
    await expect(hint).toBeVisible();
    // No second, browser-drawn tooltip on the handles.
    await expect(root.locator("[title]")).toHaveCount(0);
    // The hint sits by the box, not over the stage's other parts.
    const at = (await hint.boundingBox())!;
    expect(at.y + at.height).toBeLessThanOrEqual(box.y + 1);
    await page.keyboard.press("ArrowUp");
    await expect(page.getByTestId("stage-note")).toBeVisible();
    await page.getByRole("button", { name: locale === "ru" ? "Отменить" : "Undo" }).first().click();
    await expect(hint).toBeHidden();
    await page.getByTestId("moment-1").click();
    await page.locator('[data-stage-item="game.background"]').focus();
    await expect(hint).toHaveCount(0);
  });
}

for (const locale of ["en", "ru"] as const) {
  test(`F23: after Alt+↑ the answer's label follows it; F10: an emptied answer goes (${locale})`, async ({ page }) => {
    await openScene(page, locale);
    await page.getByTestId("moment-1").click();
    const second = page.locator('[data-stage-item="game.choice.1"]');
    await expect(second).toBeAttached({ timeout: 15_000 });
    const button = (await second.boundingBox())!;
    await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
    await expect(answerText(page)).toBeFocused();
    await page.keyboard.press("Alt+ArrowUp");
    await expect.poll(async () => (await scene(page)).steps.find((step) => step.id === "ask")!.options!.map((option) => option.label)).toEqual(["Climb down", "Stay"]);
    const label = page.getByTestId("stage-selected");
    await expect(label).toHaveCount(1);
    await expect(label).toHaveAttribute("data-stage-id", "game.choice.0");
    await expect(label.locator(".stage-tag")).toHaveText(locale === "ru" ? "Ответ 1" : "Answer 1");
    await expect(page.locator(".stage-tag", { hasText: locale === "ru" ? "Ответ 2" : "Answer 2" })).toHaveCount(0);
    // F10: emptied and closed, it goes, with Undo.
    await expect(answerText(page)).toBeFocused();
    await expect(answerText(page)).toHaveText("Climb down");
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Delete");
    await page.keyboard.press("Escape");
    await expect.poll(async () => (await scene(page)).steps.find((step) => step.id === "ask")!.options!.map((option) => option.label)).toEqual(["Stay"]);
    await expect(page.getByTestId("stage-note")).toBeVisible();
  });
}

test("F18: a moment that only changes the background is captioned with the picture's name, not its path", async ({ page }) => {
  await openScene(page, "en");
  await page.evaluate(() => {
    const { sceneId, mutateProject } = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
    mutateProject((project: never) => {
      const all = project as unknown as { scenes: Record<string, { steps: Step[]; exit: unknown }> };
      const scene = all.scenes[sceneId];
      const steps = [...scene.steps, { type: "background", id: "late_bg", asset: "assets/images/bg_hallway.png" } as unknown as Step];
      return { ...all, scenes: { ...all.scenes, [sceneId]: { ...scene, steps, exit: { type: "end" } } } };
    });
  });
  const last = page.getByTestId("moment-3");
  await expect(last.locator(".v2-moment-tx")).toHaveText("Background: bg hallway");
});

test("F2: a template without the end choice on the stage quietly shows the moment as before", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("vn-mock-no-exit", "1"));
  await openDemo(page, "en");
  const stage = page.getByTestId("story-stage");
  await page.getByTestId("moment-2").click();
  await expect(stage).toHaveAttribute("data-stage-mode", "live", { timeout: 30_000 });
  await expect(page.getByTestId("moment-2")).toHaveClass(/active/);
  // The moment is drawn (Anna is there), without answers, and nothing says it failed.
  await expect(page.locator('[data-stage-item="game.sprite.anna"]')).toBeAttached({ timeout: 15_000 });
  await expect(page.locator('[data-stage-item="game.choice.0"]')).toHaveCount(0);
  await expect(page.getByTestId("stage-destination-0")).toHaveCount(0);
  await expect(page.locator(".preview-error, [role=alert]")).toHaveCount(0);
});
