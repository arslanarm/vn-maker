import { expect, test, type Page } from "@playwright/test";
import { addStep, panel } from "./v2";

const TEXT = {
  en: {
    open: "Open demo project",
    activation: "On activation",
    examine: "Inline examine",
    substepType: "Substep type",
    addSubstep: "+ Substep",
    save: "Save",
    saved: "Saved",
    bold: "Bold",
    selected: "Selected words",
    hint: "Acts on the words selected in the field above. With nothing selected, on the whole line.",
  },
  ru: {
    open: "Открыть демо-проект",
    activation: "При активации",
    examine: "Встроенное исследование",
    substepType: "Тип подшага",
    addSubstep: "+ Подшаг",
    save: "Сохранить",
    saved: "Сохранено",
    bold: "Жирный",
    selected: "Выделенные слова",
    hint: "Меняет слова, выделенные в поле выше. Без выделения — всю реплику.",
  },
} as const;

const substep = (page: Page) =>
  page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    const steps = store.snapshot.project.scenes.rooftop.steps as any[];
    const hotspot = steps.find((step) => step.type === "hotspots");
    const line = hotspot?.hotspots?.[0]?.then?.examine?.steps?.[0];
    return line ? { speaker: line.speaker ?? null, text: line.text ?? "" } : null;
  });


async function openLineSubstep(page: Page, locale: "en" | "ru") {
  const text = TEXT[locale];
  await page.addInitScript((l) => localStorage.setItem("vn-editor-locale", l), locale);
  await page.goto("/");
  await page.getByRole("button", { name: text.open }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await addStep(page, "hotspots");
  await panel(page).getByTestId("add-hotspot-hotspots").click();
  // The selected zone's fields (a new zone is selected) hold its activation.
  const item = panel(page).getByTestId("hotspot-fields");
  await item.getByLabel(text.activation).selectOption("examine");
  await item.getByLabel(text.substepType).selectOption("line");
  await item.getByRole("button", { name: text.addSubstep }).click();
  const row = item.locator(".hotspot-substep").first();
  await expect(row).toBeVisible();
  return { item, row };
}

for (const locale of ["en", "ru"] as const) {
  test(`line sub-step in examine: edit speaker and text, Undo reverts each edit in one step, save and reload (${locale})`, async ({ page }) => {
    const text = TEXT[locale];
    const { row } = await openLineSubstep(page, locale);
    const speaker = row.getByTestId("substep-line-speaker");
    const words = row.getByTestId("substep-line-text");
    await expect(speaker).toBeVisible();
    await expect(words).toBeVisible();
    await speaker.selectOption("mira");
    await words.fill("Examine the lock");
    await expect.poll(() => substep(page)).toEqual({ speaker: "mira", text: "Examine the lock" });

    // Each edit is one Undo step: the words, then the speaker.
    await page.getByTestId("history-undo").click();
    await expect.poll(() => substep(page)).toEqual({ speaker: "mira", text: "" });
    await page.getByTestId("history-undo").click();
    // Back to the new line's own speaker: Anna, the one character on the stage.
    await expect.poll(() => substep(page)).toEqual({ speaker: "anna", text: "" });
    await page.getByTestId("history-redo").click();
    await page.getByTestId("history-redo").click();
    await expect.poll(() => substep(page)).toEqual({ speaker: "mira", text: "Examine the lock" });

    await page.getByRole("button", { name: text.save, exact: true }).click();
    await expect(page.locator('.notice[role="status"]')).toContainText(text.saved);
    await page.evaluate(async () => {
      await (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState().openPath("demo");
    });
    await expect.poll(() => substep(page)).toEqual({ speaker: "mira", text: "Examine the lock" });
  });

  test(`line sub-step in examine: formats selected words in its field and Ctrl+B toggles bold (${locale})`, async ({ page }) => {
    const text = TEXT[locale];
    const { row } = await openLineSubstep(page, locale);
    const words = row.getByTestId("substep-line-text");
    await words.fill("Examine the lock");
    await words.press("Home");
    for (let i = 0; i < 7; i += 1) await words.press("Shift+ArrowRight");
    const format = row.getByTestId("stage-format-panel");
    await expect(format).toBeVisible();
    await expect(format.locator(".stage-format-title")).toHaveText(text.selected);
    await expect(format.locator(".stage-format-hint")).toHaveText(text.hint);
    await format.getByRole("button", { name: text.bold }).click();
    await expect.poll(() => substep(page)).toEqual({ speaker: "anna", text: "{b}Examine{/b} the lock" });
    await expect(words).toHaveValue("Examine the lock");
    // Ctrl+B works on the selection too and a second press removes bold.
    await words.click();
    await words.press("End");
    for (let i = 0; i < 4; i += 1) await words.press("Shift+ArrowLeft");
    await words.press("Control+b");
    await expect.poll(() => substep(page)).toEqual({ speaker: "anna", text: "{b}Examine{/b} the {b}lock{/b}" });
    await words.press("Control+b");
    await expect.poll(() => substep(page)).toEqual({ speaker: "anna", text: "{b}Examine{/b} the lock" });
    // Without a selection the hotkey does nothing.
    await words.press("End");
    await words.press("Control+b");
    await expect.poll(() => substep(page)).toEqual({ speaker: "anna", text: "{b}Examine{/b} the lock" });
  });

  test(`line sub-step in examine: Problems -> Fix focuses its speaker field (${locale})`, async ({ page }) => {
    await openLineSubstep(page, locale);
    const field = "hotspots[0].then.examine.steps[0].speaker";
    await page.evaluate(async () => {
      const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
      store.getState().mutateProject((project: any) => {
        const rooftop = project.scenes.rooftop;
        const steps = rooftop.steps.map((step: any) =>
          step.type === "hotspots"
            ? {
                ...step,
                hotspots: step.hotspots.map((hotspot: any, index: number) =>
                  index === 0
                    ? {
                        ...hotspot,
                        then: { examine: { steps: hotspot.then.examine.steps.map((sub: any) => ({ ...sub, speaker: "ghost" })) } },
                      }
                    : hotspot,
                ),
              }
            : step,
        );
        return { ...project, scenes: { ...project.scenes, rooftop: { ...rooftop, steps } } };
      });
      await store.getState().validateNow();
    });
    await page.locator(".rail").getByRole("button", { name: locale === "ru" ? /Проблемы/ : /Problems/ }).click();
    await expect(page.getByTestId("problems-panel")).toBeVisible();
    const card = page.getByTestId("problem-card").filter({ has: page.locator('.v2-repair[title$=".speaker"]') }).first();
    await card.locator(".v2-problem-main").click();
    await card.getByTestId("problem-action").click();
    const speaker = panel(page).locator(`[data-issue-field="${field}"]`);
    await expect(speaker).toHaveCount(1);
    await expect(speaker).toBeFocused();
  });
}
