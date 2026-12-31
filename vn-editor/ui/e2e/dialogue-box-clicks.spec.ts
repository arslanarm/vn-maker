import { expect, test, type Page } from "./test";

// What a click in the dialogue box selects, and that keys pressed after it
// change nothing by accident (#g8qjncuz). Right of a short line is the line
// too, and letters pressed for the box say so (#njcjg6pz).

const TEXT = {
  en: { open: "Open demo project", box: "Dialogue box", hint: "The dialogue box is selected, not the line. To change the text, click it or press Enter." },
  ru: { open: "Открыть демо-проект", box: "Окно диалога", hint: "Выбрано окно диалога, а не реплика. Чтобы изменить текст, нажмите на него или нажмите Enter." },
} as const;
const store = (page: Page) =>
  page.evaluate(() => {
    const s = (window as any).__VN_EDITOR_STORE__.getState();
    return { selected: s.visualSelectedId as string | null, theme: JSON.stringify(s.snapshot.theme), project: JSON.stringify(s.snapshot.project), undo: s.canUndo as boolean };
  });
const selected = async (page: Page) => (await store(page)).selected;

/** The first moment with a short line; the places to click, in the page. */
async function openShortLine(page: Page, locale: "en" | "ru", text = "Hi, you.") {
  await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
  await page.goto("/");
  await page.getByRole("button", { name: TEXT[locale].open }).click();
  await page.waitForFunction(() => Boolean((window as any).__VN_EDITOR_STORE__?.getState().sceneId));
  await page.getByTestId("moment-0").click();
  const stage = page.getByTestId("story-stage");
  await expect(stage).toHaveAttribute("data-stage-mode", "live", { timeout: 30_000 });
  const step = await page.evaluate((words) => {
    const api = (window as any).__VN_EDITOR_STORE__;
    const { snapshot, sceneId } = api.getState();
    const project = structuredClone(snapshot.project);
    const line = project.scenes[sceneId].steps.find((item: any) => item.type === "line");
    line.text = words;
    line.speaker = "anna";
    // As if opened so: nothing to undo.
    api.setState({ snapshot: { ...snapshot, project } });
    return line.id as string;
  }, text);
  const frame = page.frameLocator('[data-testid="preview-frame"]');
  await expect(frame.locator("#still-line .still-text")).toHaveText(text);
  await expect(frame.locator("#still-line .still-speaker")).toBeVisible();
  if (text) await expect(stage).toHaveAttribute("data-line", step);
  const words = (await frame.locator("#still-line .still-text").boundingBox())!;
  const name = (await frame.locator("#still-line .still-speaker").boundingBox())!;
  const box = (await page.locator('[data-stage-item="game.dialogue.box"]').boundingBox())!;
  return {
    words: { x: words.x + 12, y: words.y + 11 },
    right: { x: words.x + words.width * 0.8, y: words.y + 11 },
    // The box's own: its left margin, and under the line.
    margin: { x: box.x + (words.x - box.x) / 2, y: words.y + 11 },
    empty: { x: box.x + box.width * 0.6, y: box.y + box.height * 0.6 },
    name: { x: name.x + name.width / 2, y: name.y + name.height / 2 },
  };
}

for (const locale of ["en", "ru"] as const) {
  test(`${locale}: an empty part of the box selects the box, and letters only say so`, async ({ page }) => {
    const at = await openShortLine(page, locale);
    const stage = page.getByTestId("story-stage");
    const hover = page.getByTestId("stage-hover");
    // What a click takes is shown before it.
    for (const place of [at.empty, at.margin]) {
      await page.mouse.move(place.x, place.y);
      await expect(hover).toHaveAttribute("data-stage-id", "game.dialogue.box");
      await expect(stage).toHaveCSS("cursor", "default");
    }
    for (const place of [at.words, at.right]) {
      await page.mouse.move(place.x, place.y);
      await expect(hover).toHaveAttribute("data-stage-id", "game.dialogue.text");
      await expect(stage).toHaveCSS("cursor", "text");
    }

    await page.mouse.click(at.empty.x, at.empty.y);
    expect(await selected(page)).toBe("game.dialogue.box");
    await expect(page.locator(".v2-panel .stage-theme h2")).toHaveText(TEXT[locale].box);
    const hint = page.getByTestId("stage-box-hint");
    const before = await store(page);
    // Shortcuts are not letters.
    for (const key of ["Control+z", "Control+c", "Shift"]) await page.keyboard.press(key);
    await expect(hint).toHaveCount(0);
    for (const key of ["a", "Space", "Backspace", "Delete"]) await page.keyboard.press(key);
    await expect(hint).toHaveText(TEXT[locale].hint);
    // The tag that names the box stays readable under it.
    const tag = (await page.locator(".stage-outline.selected .stage-tag").boundingBox())!;
    const shown = (await hint.boundingBox())!;
    expect(shown.y + shown.height).toBeLessThanOrEqual(tag.y);
    expect(await store(page)).toEqual(before);
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest(".v2-panel")))).toBe(false);
    // It goes by itself, and comes back with the next letter; Esc ends both.
    await expect(hint).toHaveCount(0);
    await page.keyboard.press("Backspace");
    await expect(hint).toBeVisible();
    await page.keyboard.press("Escape");
    expect(await selected(page)).toBeNull();
    await expect(hint).toHaveCount(0);
  });

  test(`${locale}: Enter with the box selected types at the end of the line`, async ({ page }) => {
    const at = await openShortLine(page, locale);
    await page.mouse.click(at.empty.x, at.empty.y);
    await page.keyboard.press("x");
    await expect(page.getByTestId("stage-box-hint")).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page.locator(".stage-text-field")).toBeFocused();
    await expect(page.getByTestId("stage-box-hint")).toHaveCount(0);
    expect(await selected(page)).toBe("game.dialogue.text");
    await page.keyboard.type(" Yes");
    expect((await store(page)).project).toContain("Hi, you. Yes");
  });

  test(`${locale}: a click right of a short row puts the cursor at its end`, async ({ page }) => {
    const at = await openShortLine(page, locale, "One\nTwo");
    const row = async () => (await page.locator(".stage-text-field").evaluate((node) => Number.parseFloat(getComputedStyle(node).lineHeight) * (node.getBoundingClientRect().height / (node as HTMLElement).offsetHeight)));
    // Opens the first row at its end.
    await page.mouse.click(at.right.x, at.right.y);
    await expect(page.locator(".stage-text-field")).toBeFocused();
    await page.keyboard.type("1");
    await expect.poll(async () => (await store(page)).project).toContain("One1\\nTwo");
    // While typing, the same for the second row and for the room under it.
    const field = (await page.locator(".stage-text-field").boundingBox())!;
    const height = await row();
    await page.mouse.click(at.right.x, field.y + height * 1.5);
    await page.keyboard.type("2");
    await expect.poll(async () => (await store(page)).project).toContain("One1\\nTwo2");
    await page.keyboard.press("Home");
    await page.mouse.click(field.x + 4, field.y + height * 2 + 4);
    await expect(page.locator(".stage-text-field")).toBeFocused();
    await page.keyboard.type("3");
    await expect.poll(async () => (await store(page)).project).toContain("One1\\nTwo23");
  });

  test(`${locale}: the name selects its line and shows who says it, no key changes that`, async ({ page }) => {
    const at = await openShortLine(page, locale);
    await page.mouse.click(at.name.x, at.name.y);
    expect(await selected(page)).toBe("game.dialogue.text");
    const speaker = page.getByTestId("stage-panel-speaker");
    await expect(speaker).toBeInViewport();
    await expect(page.locator(".v2-row.v2-lit")).toContainText(locale === "ru" ? "Кто говорит" : "Speaker");
    await expect(speaker).not.toBeFocused();
    await expect(page.locator(".stage-text-field")).toHaveCount(0);
    const before = await store(page);
    for (const key of ["Enter", "m", "ArrowDown", "Backspace", "Delete", "Enter"]) await page.keyboard.press(key);
    expect(await store(page)).toEqual(before);
    await expect(page.locator(".stage-text-field")).toHaveCount(0);
    // One more click takes the name's plate, and its frame says so before it.
    const hover = page.getByTestId("stage-hover");
    await expect(hover).toHaveAttribute("data-stage-id", "game.dialogue.name");
    await page.mouse.move(at.name.x + 5, at.name.y + 2);
    await expect(hover).toHaveAttribute("data-stage-id", "game.dialogue.name");
    await page.mouse.click(at.name.x + 5, at.name.y + 2);
    expect(await selected(page)).toBe("game.dialogue.name");
    await expect(page.locator(".v2-panel .stage-theme h2")).toHaveText(locale === "ru" ? "Плашка имени" : "Name plate");
    for (const key of ["Enter", "Enter", "a"]) await page.keyboard.press(key);
    expect((await store(page)).theme).toBe(before.theme);
    await page.mouse.click(at.name.x + 5, at.name.y + 2);
    expect(await selected(page)).toBe("game.dialogue.box");
    // A click on the words types in them; the name is not pointed out any more.
    await page.mouse.click(at.words.x, at.words.y);
    await expect(page.locator(".stage-text-field")).toBeFocused();
    await expect(page.locator(".v2-row.v2-lit")).toHaveCount(0);
  });

  test(`${locale}: the tutorial tells where to click`, async ({ page }) => {
    await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
    await page.goto("/");
    await page.getByRole("button", { name: locale === "ru" ? /обучение/i : /tutorial/i }).first().click();
    await page.getByTestId("tutorial-step-change_box_colour").getByRole("button").first().click();
    await expect(page.getByTestId("tutorial-step-change_box_colour")).toContainText(locale === "ru"
      ? "Нажмите на пустое место окна диалога в превью (не на текст). Изменения применятся во всех сценах."
      : "Click an empty part of the dialogue box in the preview (not the text). Changes apply to every scene.");
  });
}

test("clicking again in the empty part takes what stands behind the box, never the line", async ({ page }) => {
  const at = await openShortLine(page, "en");
  const seen: (string | null)[] = [];
  for (let i = 0; i < 4; i += 1) {
    await page.mouse.click(at.empty.x, at.empty.y);
    seen.push(await selected(page));
  }
  expect(seen[0]).toBe("game.dialogue.box");
  expect(seen).toContain("game.background");
  expect(seen).not.toContain("game.dialogue.text");
});

test("a click beside the words while typing ends it, keeps the words and selects the box", async ({ page }) => {
  const at = await openShortLine(page, "en");
  await page.mouse.click(at.words.x, at.words.y);
  await expect(page.locator(".stage-text-field")).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.type(" Yes");
  const box = (await page.locator('[data-stage-item="game.dialogue.box"]').boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.6);
  await expect.poll(() => selected(page)).toBe("game.dialogue.box");
  await expect(page.locator(".stage-text-field")).toHaveCount(0);
  expect((await store(page)).project).toContain("Hi, you. Yes");
});

test("an empty line is clicked anywhere in its text area", async ({ page }) => {
  const at = await openShortLine(page, "en", "");
  await expect(async () => {
    await page.mouse.click(at.empty.x, at.empty.y + 2);
    await expect(page.locator(".stage-text-field")).toBeFocused({ timeout: 1000 });
  }).toPass();
});

test("the quick menu is dragged at once, also with the dialogue box selected (#8w93cge4)", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("vn-mock-stage-quick", "1"));
  const at = await openShortLine(page, "en");
  const theme = () => page.evaluate(() => {
    const { quick_bar, dialogue } = (window as any).__VN_EDITOR_STORE__.getState().snapshot.theme;
    return { bar: quick_bar?.positioning ?? null, box: dialogue?.box?.positioning ?? null };
  });
  const middle = async () => {
    const box = (await page.frameLocator('[data-testid="preview-frame"]').locator('[data-mock-quick-button="auto"]').boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  await page.mouse.click(at.empty.x, at.empty.y);
  await expect.poll(() => selected(page)).toBe("game.dialogue.box");
  await expect(page.getByTestId("visual-grab")).toBeVisible();
  const before = await theme();
  // A click still selects what is under it: on Scenes, the whole menu.
  let button = await middle();
  await page.mouse.click(button.x, button.y);
  await expect.poll(() => selected(page)).toBe("game.quick.inline");
  await page.mouse.click(at.empty.x, at.empty.y);
  await expect.poll(() => selected(page)).toBe("game.dialogue.box");
  button = await middle();
  await page.mouse.move(button.x, button.y);
  await page.mouse.down();
  await page.mouse.move(button.x + 30, button.y - 60, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => selected(page)).toBe("game.quick.inline");
  const after = await theme();
  expect(after.bar).not.toEqual(before.bar);
  expect(after.box).toEqual(before.box);
});
