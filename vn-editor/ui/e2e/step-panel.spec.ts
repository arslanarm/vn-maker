import { expect, test, type Locator, type Page } from "@playwright/test";

// #z28cc3hj: step order, duplicate and delete in the moment strip; the line's
// "Show as" segments; the selected step's own panel and the scene's ending.

const TEXT = {
  en: {
    open: "Open demo project",
    duplicate: "Duplicate step",
    remove: "Delete step",
    deleted: "Step deleted.",
    undo: "Undo",
    background: "Background",
    showAs: "Show as",
    box: "Dialogue box",
    caption: "Caption",
    captionStyle: "Caption style",
    ending: "How it ends",
    endings: ["End", "Go to scene", "Choice", "Branch on flags"],
    library: "Library",
    appears: "Where it appears",
  },
  ru: {
    open: "Открыть демо-проект",
    duplicate: "Дублировать шаг",
    remove: "Удалить шаг",
    deleted: "Шаг удалён.",
    undo: "Отменить",
    background: "Фон",
    showAs: "Показать как",
    box: "Окно диалога",
    caption: "Субтитр",
    captionStyle: "Стиль субтитра",
    ending: "Как заканчивается сцена",
    endings: ["Конец", "Перейти к сцене", "Выбор", "Ветвление по флагам"],
    library: "Библиотека",
    appears: "Где появляется",
  },
} as const;

const INK = "rgb(240, 239, 236)";
const RED = "rgb(255, 117, 102)";

async function openDemo(page: Page, locale: "en" | "ru", size = { width: 1280, height: 720 }) {
  await page.setViewportSize(size);
  await page.addInitScript((l) => localStorage.setItem("vn-editor-locale", l), locale);
  await page.goto("/");
  await page.getByRole("button", { name: TEXT[locale].open }).click();
  await expect(page.getByTestId("moment-strip")).toBeVisible();
}

const steps = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    return (s.snapshot.project.scenes[s.sceneId].steps as { id: string; type: string; presentation?: string; speaker?: string | null; caption_style?: string }[]);
  });
const exitType = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    return s.snapshot.project.scenes[s.sceneId].exit.type as string;
  });
const undo = (page: Page) =>
  page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState().undo());

async function everyStep(page: Page) {
  await page.getByTestId("strip-mode-toggle").click();
  await expect(page.getByTestId("strip-steps")).toBeVisible();
}

const focusedTestId = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute("data-testid") ?? "");

/** Nothing inside is cut: no text wider than its box, nothing past the panel's right edge. */
async function notCut(scope: Locator, selector: string) {
  const cut = await scope.evaluate((root, sel) => {
    const edge = root.getBoundingClientRect().right;
    return [...root.querySelectorAll<HTMLElement>(sel)]
      .filter((el) => el.offsetParent !== null)
      .filter((el) => el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().right > edge + 1)
      .map((el) => el.textContent?.trim() || el.tagName);
  }, selector);
  expect(cut).toEqual([]);
}

for (const locale of ["en", "ru"] as const) {
  const text = TEXT[locale];

  test(`steps move with Alt+↑/↓ and by dragging, one Undo each (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    await everyStep(page);
    const before = (await steps(page)).map((s) => s.id);

    await page.getByTestId("strip-step-1").click();
    await page.keyboard.press("Alt+ArrowDown");
    await expect.poll(async () => (await steps(page)).map((s) => s.id)).toEqual([before[0], before[2], before[1], ...before.slice(3)]);
    // The card keeps the focus and the selection where it went.
    await expect.poll(() => focusedTestId(page)).toBe("strip-step-2");
    await expect(page.getByTestId("strip-step-2")).toHaveClass(/active/);
    await page.keyboard.press("Alt+ArrowUp");
    await expect.poll(async () => (await steps(page)).map((s) => s.id)).toEqual(before);
    // The moved card takes the focus on the next frame; wait for it before moving the focus on.
    await expect.poll(() => focusedTestId(page)).toBe("strip-step-1");
    // The first step can't go earlier.
    await page.getByTestId("strip-step-0").focus();
    await expect(page.getByTestId("strip-step-0")).toBeFocused();
    await page.keyboard.press("Alt+ArrowUp");
    expect((await steps(page)).map((s) => s.id)).toEqual(before);

    // Drag the first card past the third.
    const from = (await page.getByTestId("strip-step-0").boundingBox())!;
    const to = (await page.getByTestId("strip-step-2").boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2, { steps: 3 });
    await page.mouse.move(to.x + to.width / 2 + 4, to.y + to.height / 2, { steps: 12 });
    await page.mouse.up();
    await expect.poll(async () => (await steps(page)).map((s) => s.id)).toEqual([before[1], before[2], before[0], ...before.slice(3)]);
    await undo(page);
    await expect.poll(async () => (await steps(page)).map((s) => s.id)).toEqual(before);
  });

  test(`a newer focus wins over the moved card's late focus (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    await everyStep(page);
    const before = (await steps(page)).map((s) => s.id);
    await page.getByTestId("strip-step-1").click();
    // Alt+↓ and a focus elsewhere in one task, before the next frame: what CI
    // hit now and then under load.
    await page.evaluate(() => {
      document.querySelector<HTMLElement>('[data-testid="strip-step-1"]')!
        .dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", altKey: true, bubbles: true, cancelable: true }));
      document.querySelector<HTMLElement>('[data-testid="strip-step-0"]')!.focus();
    });
    await expect.poll(async () => (await steps(page)).map((s) => s.id)).toEqual([before[0], before[2], before[1], ...before.slice(3)]);
    // Two frames later the focus is still where it was put last.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    await expect(page.getByTestId("strip-step-0")).toBeFocused();
  });

  test(`two quick moves: the moved card keeps the focus even when frames come late (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    await everyStep(page);
    const before = (await steps(page)).map((s) => s.id);
    await page.getByTestId("strip-step-1").click();
    // Alt+↓, then Alt+↑ on the moved card before the first move's frame runs:
    // what CI hit under load. The strip redraws in between (a microtask).
    await page.evaluate(async () => {
      const press = (testId: string, key: string) => document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)!
        .dispatchEvent(new KeyboardEvent("keydown", { key, altKey: true, bubbles: true, cancelable: true }));
      press("strip-step-1", "ArrowDown");
      await Promise.resolve();
      press("strip-step-2", "ArrowUp");
    });
    await expect.poll(async () => (await steps(page)).map((s) => s.id)).toEqual(before);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    // The card that moved down and back up has the focus, at its place again.
    await expect.poll(() => focusedTestId(page)).toBe("strip-step-1");
  });

  test(`the card menu and Delete duplicate and delete any step, with Undo in the note (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    await everyStep(page);
    const before = await steps(page);

    // Right click: a small menu with the panel's actions.
    await page.getByTestId("strip-step-2").click({ button: "right" });
    const menu = page.getByTestId("strip-step-menu");
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("menuitem")).toHaveText([text.duplicate, text.remove]);
    // Keyboard: the first item has the focus; Escape closes and gives it back.
    await expect.poll(() => focusedTestId(page)).toBe("strip-step-duplicate");
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect.poll(() => focusedTestId(page)).toBe("strip-step-2");

    // The keyboard's own context menu opens it at the card; Enter duplicates.
    await page.keyboard.press("Shift+F10");
    await expect(menu).toBeVisible();
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await steps(page)).length).toBe(before.length + 1);
    const after = await steps(page);
    expect(after[3].type).toBe(before[2].type);
    expect(after[3].id).not.toBe(before[2].id);
    await expect(page.getByTestId("strip-step-3")).toHaveClass(/active/);
    await expect.poll(() => focusedTestId(page)).toBe("strip-step-3");

    // Delete on the focused card, then Undo from the note.
    await page.keyboard.press("Delete");
    await expect.poll(async () => (await steps(page)).map((s) => s.id)).toEqual(before.map((s) => s.id));
    const note = page.getByTestId("stage-note");
    await expect(note).toContainText(text.deleted);
    await note.getByRole("button", { name: text.undo }).click();
    await expect.poll(async () => (await steps(page)).length).toBe(before.length + 1);

    // The menu deletes too.
    await page.getByTestId("strip-step-0").click({ button: "right" });
    await menu.getByRole("menuitem", { name: text.remove }).click();
    await expect.poll(async () => (await steps(page))[0].id).not.toBe(before[0].id);
    await expect(note).toContainText(text.deleted);
  });

  test(`a step without stage controls shows its own form under a 34 px title, with Duplicate and Delete (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    await everyStep(page);
    const before = await steps(page);
    await page.getByTestId("strip-step-0").click();
    const panel = page.getByTestId("stage-inspector");
    await expect(panel).toHaveAttribute("data-step-type", "background");
    const head = panel.locator(":scope > .stage-panel-head");
    await expect(head.locator("h2")).toHaveText(text.background);
    expect((await head.boundingBox())!.height).toBeCloseTo(34, 0);
    // The old form is inside, without its own "Step" title.
    await expect(panel.locator('[data-issue-field="asset"]')).toBeVisible();
    await expect(panel.locator("h3", { hasText: /^(Step|Шаг)$/ })).toHaveCount(0);
    // No stray "—" from the transition picker's empty thumbnail.
    await expect(panel.locator(".transition-thumb")).toBeHidden();
    await expect(panel.getByText(/^[–—]$/)).toBeHidden();

    const duplicate = panel.getByTestId("stage-duplicate-step");
    const remove = panel.getByTestId("stage-delete-step");
    await expect(duplicate).toHaveText(text.duplicate);
    await expect(remove).toHaveText(text.remove);
    // Delete has Undo: quiet at rest, red only when pointed at.
    await page.mouse.move(0, 0);
    expect(await remove.evaluate((el) => getComputedStyle(el).color)).toBe(INK);
    await remove.hover();
    await expect.poll(() => remove.evaluate((el) => getComputedStyle(el).color)).toBe(RED);

    await duplicate.click();
    await expect.poll(async () => (await steps(page)).length).toBe(before.length + 1);
    await expect(page.getByTestId("strip-step-1")).toHaveClass(/active/);
    await panel.getByTestId("stage-delete-step").click();
    await expect.poll(async () => (await steps(page)).map((s) => s.id)).toEqual(before.map((s) => s.id));
    await expect(page.getByTestId("stage-note")).toContainText(text.deleted);

    // Back to the shelf closes the step's panel.
    await panel.getByTestId("stage-back").click();
    await expect(page.getByTestId("stage-shelf")).toBeVisible();
  });

  test(`a line is shown as a dialogue box or a caption, with a caption style (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    await everyStep(page);
    const lines = (await steps(page)).map((s, i) => ({ ...s, i })).filter((s) => s.type === "line");
    const line = lines[0];
    await page.getByTestId(`strip-step-${line.i}`).click();
    const panel = page.getByTestId("stage-inspector");
    const showAs = panel.getByRole("radiogroup", { name: text.showAs });
    await expect(showAs.getByRole("radio")).toHaveText([text.box, text.caption]);
    await expect(showAs.getByRole("radio", { name: text.box })).toHaveAttribute("aria-checked", "true");
    await expect(panel.getByTestId("stage-caption-style")).toHaveCount(0);

    // Keyboard: arrows move along the segments.
    await showAs.getByRole("radio", { name: text.box }).focus();
    await page.keyboard.press("ArrowRight");
    await expect.poll(async () => (await steps(page))[line.i].presentation).toBe("caption");
    const asCaption = (await steps(page))[line.i];
    expect(asCaption.speaker ?? null).toBeNull();
    expect(asCaption.caption_style).toBe("default");
    const style = panel.getByTestId("stage-caption-style");
    await expect(style).toBeVisible();
    await expect(style).toHaveAccessibleName(text.captionStyle);
    // A caption has no speaker field.
    await expect(panel.getByTestId("stage-panel-speaker")).toHaveCount(0);

    await showAs.getByRole("radio", { name: text.box }).click();
    await expect.poll(async () => (await steps(page))[line.i].presentation ?? null).toBeNull();
    expect((await steps(page))[line.i].speaker).toBe(line.speaker);
    await expect(panel.getByTestId("stage-panel-speaker")).toBeVisible();
  });

  test(`one line's speaker never comes back on another line (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    await everyStep(page);
    const lines = (await steps(page)).map((s, i) => ({ ...s, i })).filter((s) => s.type === "line");
    const a = lines.find((s) => s.speaker)!;
    const b = lines.find((s) => s.i !== a.i)!;
    // B is a caption with no speaker of its own.
    await page.evaluate((id) => {
      const s = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
      s.mutateProject((project: any) => {
        const scene = project.scenes[s.sceneId];
        const steps = scene.steps.map((step: any) => {
          if (step.id !== id) return step;
          const { speaker: _speaker, ...rest } = step;
          return { ...rest, presentation: "caption", caption_style: "default" };
        });
        return { ...project, scenes: { ...project.scenes, [s.sceneId]: { ...scene, steps } } };
      });
    }, b.id);
    await expect.poll(async () => (await steps(page))[b.i].presentation).toBe("caption");

    const panel = page.getByTestId("stage-inspector");
    const showAs = panel.getByRole("radiogroup", { name: text.showAs });
    await page.getByTestId(`strip-step-${a.i}`).click();
    await showAs.getByRole("radio", { name: text.caption }).click();
    await expect.poll(async () => (await steps(page))[a.i].presentation).toBe("caption");

    await page.getByTestId(`strip-step-${b.i}`).click();
    await expect(showAs.getByRole("radio", { name: text.caption })).toHaveAttribute("aria-checked", "true");
    await showAs.getByRole("radio", { name: text.box }).click();
    await expect.poll(async () => (await steps(page))[b.i].presentation ?? null).toBeNull();
    expect((await steps(page))[b.i].speaker ?? null).toBeNull();
    await expect(panel.getByTestId("stage-panel-speaker")).toBeVisible();
  });

  test(`"Then the story goes to" opens how the scene ends, its kind as segments (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    const before = await exitType(page);
    await page.getByTestId("moment-ending").click();
    const panel = page.getByTestId("stage-inspector");
    await expect(panel.locator(":scope > .stage-panel-head h2")).toHaveText(text.ending);
    const kinds = panel.getByRole("radiogroup").first();
    await expect(kinds.getByRole("radio")).toHaveText([...text.endings]);
    await expect(kinds.getByRole("radio", { name: text.endings[2] })).toHaveAttribute("aria-checked", "true");
    await notCut(panel, ".v2-segment");
    await kinds.getByRole("radio", { name: text.endings[0] }).click();
    await expect.poll(() => exitType(page)).toBe("end");
    await expect(panel).toHaveAttribute("data-ending", "end");
    await undo(page);
    await expect.poll(() => exitType(page)).toBe(before);
  });

  test(`the character card's "Where it appears" header is 12 px semibold (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    await page.locator(".rail").getByRole("button", { name: text.library, exact: true }).click();
    const head = page.getByTestId("character-appears").locator(":scope > .muted").first();
    await expect(head).toHaveText(text.appears);
    expect(await head.evaluate((el) => ({ size: getComputedStyle(el).fontSize, weight: getComputedStyle(el).fontWeight }))).toEqual({ size: "12px", weight: "600" });
  });

  for (const size of [{ width: 1440, height: 900 }, { width: 1280, height: 720 }]) {
    test(`nothing is cut in the step panels, the menu and the ending at ${size.width}×${size.height} (${locale})`, async ({ page }) => {
      await openDemo(page, locale, size);
      await page.getByTestId("moment-ending").click();
      const panel = page.getByTestId("stage-inspector");
      await notCut(panel, ":scope > .stage-panel-head h2, :scope > .stage-panel-head button, .v2-segment");
      await everyStep(page);
      await page.getByTestId("strip-step-0").click();
      await expect(panel).toHaveAttribute("data-step-type", "background");
      await notCut(panel, ":scope > .stage-panel-head h2, :scope > .stage-panel-head button, .stage-step-actions button");
      const line = (await steps(page)).findIndex((s) => s.type === "line");
      await page.getByTestId(`strip-step-${line}`).click();
      await notCut(panel, ".v2-segment, .stage-panel-actions button");
      await page.getByTestId(`strip-step-${line}`).click({ button: "right" });
      const menu = page.getByTestId("strip-step-menu");
      await notCut(menu, "button");
      const box = (await menu.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(size.width);
      expect(box.y + box.height).toBeLessThanOrEqual(size.height);
    });
  }
}

// #ypncgdhg: the head of every step's panel, at the panel's usual width.
for (const locale of ["en", "ru"] as const) {
  test(`the title of every kind of step can be read whole (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    const kinds = await page.evaluate(() => {
      const state = (window as any).__VN_EDITOR_STORE__.getState();
      const all = [
        { type: "background", asset: "assets/images/bg_rooftop.png" },
        { type: "show", character: "anna", expression: "neutral", position: "center" },
        { type: "hide", character: "anna" },
        { type: "line", text: "One" },
        { type: "line", text: "Two", presentation: "caption" },
        { type: "music", asset: null },
        { type: "sound", asset: "assets/audio/door_open.ogg" },
        { type: "camera", zoom: 1.2, duration_ms: 300 },
        { type: "camera_shake", strength: 0.5, duration_ms: 300 },
        { type: "scene_effect", dim: 0.3 },
        { type: "insert_show", insert: "photo", asset: "assets/images/bg_rooftop.png" },
        { type: "insert_hide", insert: "photo" },
        { type: "hotspots", hotspots: [] },
        { type: "set", variable: "met_anna", value: true },
        { type: "choice", options: [{ label: "A", then: "continue" }] },
        { type: "jump", to: state.sceneId },
      ].map((step, index) => ({ id: `k${index}`, ...step }));
      state.mutateProject((data: any) => ({ ...data, scenes: { ...data.scenes, [state.sceneId]: { ...data.scenes[state.sceneId], steps: all } } }));
      return all.map((step) => step.type);
    });
    await everyStep(page);
    let wrapped = 0;
    for (const [index, kind] of kinds.entries()) {
      await page.getByTestId(`strip-step-${index}`).click();
      const head = page.locator("[data-testid=stage-inspector] .stage-panel-head").first();
      await expect(head, kind).toBeVisible();
      const seen = await head.evaluate((node) => {
        const title = node.querySelector("h2")!;
        const back = node.querySelector<HTMLElement>("[data-testid=stage-back]");
        const range = document.createRange();
        range.selectNodeContents(title);
        const [h, t, r, b] = [node, title, range, back].map((item) => item?.getBoundingClientRect());
        return {
          cut: title.scrollWidth > title.clientWidth + 1 || r!.bottom > h!.bottom + 1,
          lines: Math.round(r!.height / 18),
          apart: !b || (t!.right <= b.left && h!.right - b.right <= 1 && b.top - h!.top <= 5),
        };
      });
      expect(seen.cut, `${kind} is cut`).toBe(false);
      expect(seen.apart, `${kind}: the button stays at the top right`).toBe(true);
      expect(seen.lines, kind).toBeLessThanOrEqual(2);
      if (seen.lines === 2) wrapped += 1;
      const back = head.getByTestId("stage-back");
      if (await back.count()) {
        await expect(back).toHaveText(locale === "ru" ? "← К полке" : "← Shelf");
        await expect(back).toHaveAttribute("title", locale === "ru" ? "К полке" : "Back to the shelf");
      }
      if (kind === "set" && locale === "en") await expect(head.locator("h2")).toHaveText("Remember something");
    }
    // Only the longest Russian one needs the second line.
    expect(wrapped).toBe(locale === "ru" ? 2 : 0);
  });
}
