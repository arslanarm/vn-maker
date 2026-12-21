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

/** The demo's first scene with one line, shown live on the stage. */
async function openLine(page: Page, lang: "en" | "ru") {
  await page.addInitScript((value) => localStorage.setItem("vn-editor-locale", value), lang);
  await page.goto("/");
  await page.getByRole("button", { name: TEXT[lang].open }).click();
  await page.waitForFunction(() => Boolean((window as unknown as { __VN_EDITOR_STORE__?: Store }).__VN_EDITOR_STORE__?.getState().sceneId));
  await page.evaluate(() => {
    const { sceneId, mutateProject } = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
    mutateProject((project: never) => {
      const all = project as unknown as { scenes: Record<string, { steps: Step[] }> };
      const backgrounds = all.scenes[sceneId].steps.filter((step) => step.type === "background").slice(0, 1);
      return {
        ...all,
        scenes: { ...all.scenes, [sceneId]: { ...all.scenes[sceneId], steps: [...backgrounds, { type: "line", id: "one", speaker: "anna", text: "One" }] } },
      };
    });
  });
  await page.getByTestId("moment-0").click();
  await expect(page.getByTestId("story-stage")).toHaveAttribute("data-stage-mode", "live", { timeout: 30_000 });
  const item = page.locator('[data-stage-item="game.dialogue.text"]');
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
