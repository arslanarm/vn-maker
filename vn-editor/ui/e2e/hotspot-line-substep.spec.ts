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
  },
  ru: {
    open: "Открыть демо-проект",
    activation: "При активации",
    examine: "Встроенное исследование",
    substepType: "Тип подшага",
    addSubstep: "+ Подшаг",
    save: "Сохранить",
    saved: "Сохранено",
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

const hotspotStepIndex = (page: Page) =>
  page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    return (store.snapshot.project.scenes.rooftop.steps as any[]).findIndex((step) => step.type === "hotspots");
  });

async function openLineSubstep(page: Page, locale: "en" | "ru") {
  const text = TEXT[locale];
  await page.addInitScript((l) => localStorage.setItem("vn-editor-locale", l), locale);
  await page.goto("/");
  await page.getByRole("button", { name: text.open }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await addStep(page, "hotspots");
  await panel(page).getByTestId("add-hotspot-hotspots").click();
  const item = panel(page).locator(".hotspot-item").first();
  await item.getByLabel(text.activation).selectOption("examine");
  await item.getByLabel(text.substepType).selectOption("line");
  await item.getByRole("button", { name: text.addSubstep }).click();
  const row = item.locator(".hotspot-substep").first();
  await expect(row).toBeVisible();
  return { item, row };
}

for (const locale of ["en", "ru"] as const) {
  test(`line sub-step in examine: edit speaker and text, Undo one step, save and reload (${locale})`, async ({ page }) => {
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
    await expect.poll(() => substep(page)).toEqual({ speaker: null, text: "" });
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

  test(`line sub-step in examine: Problems -> Fix focuses its speaker field (${locale})`, async ({ page }) => {
    await openLineSubstep(page, locale);
    const stepIndex = await hotspotStepIndex(page);
    const field = "hotspots[0].then.examine.steps[0].speaker";
    await page.evaluate(async ({ stepIndex, field }) => {
      const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
      await store.getState().validateNow();
      store.getState().addIssues([
        {
          severity: "error",
          kind: "unknown_variable",
          scene: "rooftop",
          step: stepIndex,
          field,
          message: "Substep field test",
          params: { variable: "flag" },
          target: { kind: "story_field", sceneId: "rooftop", stepIndex, field },
        },
      ]);
    }, { stepIndex, field });
    await page.locator(".rail").getByRole("button", { name: locale === "ru" ? /Проблемы/ : /Problems/ }).click();
    await expect(page.getByTestId("problems-panel")).toBeVisible();
    const card = page.getByTestId("problem-card").filter({ hasText: "flag" }).first();
    await card.locator(".v2-problem-main").click();
    await card.getByTestId("problem-action").click();
    const speaker = panel(page).locator(`[data-issue-field="${field}"]`);
    await expect(speaker).toHaveCount(1);
    await expect(speaker).toBeFocused();
  });
}
