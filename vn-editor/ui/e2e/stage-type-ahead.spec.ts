import { expect, test, type Page } from "@playwright/test";

// #hjnmsegm (QA "artist from scratch" P1-1, P2-8): letters typed right after
// Enter on the stage reach the new line, a stray Enter while a line field
// opens makes no empty step, and a new Choice puts the cursor in its first
// answer.

type Step = { id: string; type: string; speaker?: string; text?: string; options?: Array<{ label: string; then: unknown }> };
type Store = {
  getState(): {
    sceneId: string;
    snapshot: { project: { scenes: Record<string, { steps: Step[] }> } };
    mutateProject(f: (p: never) => unknown): void;
  };
};

const TEXT = {
  en: { open: "Open demo project", first: "Mira saw it first.", second: "Then the light went out." },
  ru: { open: "Открыть демо-проект", first: "Мира увидела первой.", second: "Потом свет погас." },
} as const;

async function lines(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const current = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
    return current.snapshot.project.scenes[current.sceneId].steps.filter((step) => step.type === "line").map((step) => step.text ?? "");
  });
}

/** The demo's first scene with one line (or a caption), typed on the stage. */
async function openLine(page: Page, lang: "en" | "ru", caption = false) {
  await page.addInitScript((value) => localStorage.setItem("vn-editor-locale", value), lang);
  await page.goto("/");
  await page.getByRole("button", { name: TEXT[lang].open }).click();
  await page.waitForFunction(() => Boolean((window as unknown as { __VN_EDITOR_STORE__?: Store }).__VN_EDITOR_STORE__?.getState().sceneId));
  await page.evaluate((asCaption) => {
    const { sceneId, mutateProject } = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
    mutateProject((project: never) => {
      const all = project as unknown as { scenes: Record<string, { steps: Step[] }> };
      const backgrounds = all.scenes[sceneId].steps.filter((step) => step.type === "background").slice(0, 1);
      return {
        ...all,
        scenes: { ...all.scenes, [sceneId]: { ...all.scenes[sceneId], steps: [...backgrounds, { type: "line", id: "one", text: "One", ...(asCaption ? { presentation: "caption" } : { speaker: "anna" }) }] } },
      };
    });
  }, caption);
  await page.getByTestId("moment-0").click();
  await expect(page.getByTestId("story-stage")).toHaveAttribute("data-stage-mode", "live", { timeout: 30_000 });
  const item = page.locator('[data-stage-item="game.dialogue.text"], [data-stage-item="game.dialogue.caption"]').first();
  await expect(item).toBeAttached();
  await item.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("stage-text")).toHaveAttribute("data-ready", "true");
  await page.keyboard.press("End");
}

for (const lang of ["en", "ru"] as const) {
  test(`${lang}: letters typed right after Enter all reach the new line, twice in a row`, async ({ page }) => {
    await openLine(page, lang);
    // No pause at all: Enter, the words, Enter, the words.
    await page.keyboard.press("Enter");
    await page.keyboard.type(TEXT[lang].first, { delay: 0 });
    await page.keyboard.press("Enter");
    await page.keyboard.type(TEXT[lang].second, { delay: 0 });
    await expect.poll(() => lines(page), { timeout: 15_000 }).toEqual(["One", TEXT[lang].first, TEXT[lang].second]);
    // The last line's field has the focus and the caret after its last letter.
    await expect(page.getByTestId("stage-text")).toHaveAttribute("data-ready", "true");
    await expect(page.locator(".stage-text-field")).toBeFocused();
    await expect(page.getByTestId("stage-type-ahead")).toHaveCount(0);
    await page.keyboard.type("!", { delay: 0 });
    await expect.poll(() => lines(page)).toEqual(["One", TEXT[lang].first, `${TEXT[lang].second}!`]);
  });

  test(`${lang}: a stray Enter while the next line opens makes no empty step`, async ({ page }) => {
    await openLine(page, lang);
    await page.keyboard.press("Enter");
    // A second Enter before anything is typed in the new line.
    await page.keyboard.press("Enter");
    await page.keyboard.type(TEXT[lang].first, { delay: 0 });
    await expect.poll(() => lines(page), { timeout: 15_000 }).toEqual(["One", TEXT[lang].first]);
    await expect(page.locator(".stage-text-field")).toBeFocused();
    // And Enter in an empty, opened line leaves it as it is.
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("stage-text")).toHaveAttribute("data-ready", "true");
    await page.keyboard.press("Enter");
    await page.keyboard.type("x", { delay: 0 });
    await expect.poll(() => lines(page), { timeout: 15_000 }).toEqual(["One", TEXT[lang].first, "x"]);
  });

  test(`${lang}: Backspace right after Enter takes back letters held for the new line`, async ({ page }) => {
    await openLine(page, lang);
    await page.keyboard.press("Enter");
    await page.keyboard.type("Ab", { delay: 0 });
    await page.keyboard.press("Backspace");
    await page.keyboard.type("c", { delay: 0 });
    await expect.poll(() => lines(page), { timeout: 15_000 }).toEqual(["One", "Ac"]);
  });
}

/** Texts of the scene's lines after one Undo, and after one Redo. */
async function undoRedo(page: Page): Promise<[string[], string[]]> {
  const step = (name: "undo" | "redo") => page.evaluate((which) => {
    (window as unknown as { __VN_EDITOR_STORE__: { getState(): Record<string, () => void> } }).__VN_EDITOR_STORE__.getState()[which]();
  }, name);
  await step("undo");
  const undone = await lines(page);
  await step("redo");
  return [undone, await lines(page)];
}

// #8sbzhrvb: letters held for a line that then opens in the panel, and what is
// typed there, are one step in Undo.
for (const lang of ["en", "ru"] as const) {
  test(`${lang}: held letters and the rest typed in the panel undo in one step`, async ({ page }) => {
    await openLine(page, lang, true);
    // The next line can't be typed on the stage: the player stops measuring.
    await page.evaluate(() => localStorage.setItem("vn-mock-old-captions", "1"));
    await page.keyboard.press("Enter");
    await page.keyboard.type(TEXT[lang].first.slice(0, 4), { delay: 0 });
    const box = page.getByTestId("stage-line-text");
    await expect(box).toBeFocused();
    await expect(box).toHaveValue(TEXT[lang].first.slice(0, 4));
    // Longer than the pause that parts two steps of typing in one field.
    await page.waitForTimeout(700);
    await page.keyboard.type(TEXT[lang].first.slice(4), { delay: 0 });
    await expect.poll(() => lines(page)).toEqual(["One", TEXT[lang].first]);
    expect(await undoRedo(page)).toEqual([["One", ""], ["One", TEXT[lang].first]]);
  });
}
