// Letters the game's fonts lack: named in Problems with a jump to the line,
// and said again after the export (#zf5y8y9e). The mock's fonts have every
// letter but pictures such as ☕.
import { expect, test, type Page } from "@playwright/test";
import { panel } from "./v2";

const L = {
  en: {
    open: "Open demo project",
    problems: /Problems/,
    exportBtn: "Export",
    folder: "Choose folder…",
    run: /^Export for /,
    message: "The font for lines can’t show ☕ (scene “Rooftop”, line 2). Replace the character or choose another font.",
  },
  ru: {
    open: "Открыть демо-проект",
    problems: /Проблемы/,
    exportBtn: "Экспорт",
    folder: "Выбрать папку…",
    run: /^Экспортировать/,
    message: "Шрифт реплик не может показать знак ☕ (сцена «Rooftop», реплика 2). Замените знак или выберите другой шрифт.",
  },
} as const;

type Store = { getState: () => any };
const letters = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState().snapshot?.issues.filter(
      (issue: any) => issue.kind === "unrenderable_characters",
    ),
  );

/** Write `text` into the second line of the Rooftop scene. */
async function secondLine(page: Page, text: string): Promise<void> {
  await page.evaluate((value) => {
    const state = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
    state.mutateProject((project: any) => {
      const lines = project.scenes.rooftop.steps.map((step: any, index: number) => [step.type, index]).filter(([type]: any) => type === "line");
      const at = lines[1][1];
      const steps = project.scenes.rooftop.steps.map((step: any, index: number) => (index === at ? { ...step, text: value } : step));
      return { ...project, scenes: { ...project.scenes, rooftop: { ...project.scenes.rooftop, steps } } };
    });
  }, text);
}

for (const lang of ["en", "ru"] as const) {
  const l = L[lang];
  test(`a letter no font has is named in Problems and after the export (${lang})`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem("vn-editor-locale", value), lang);
    await page.goto("/");
    await page.getByRole("button", { name: l.open }).click();
    await expect.poll(() => letters(page)).toEqual([]);

    // Ukrainian letters come from the second font: nothing to report.
    await secondLine(page, "Її ґанок № 5 — 10 €");
    await secondLine(page, "Кофе ☕ на крыше ☕");
    await expect.poll(async () => (await letters(page)).length).toBe(1);

    await page.locator(".rail").getByRole("button", { name: l.problems }).click();
    const card = page.getByTestId("problem-card").filter({ hasText: "☕" });
    await expect(card).toHaveCount(1);
    await expect(card.locator(".issue-message")).toHaveText(l.message);
    await card.getByTestId("problem-action").click();
    // The line itself is open, not only its scene.
    await expect(panel(page).getByText("Кофе ☕ на крыше ☕").first()).toBeVisible();

    await page.getByRole("button", { name: l.exportBtn, exact: true }).click();
    await expect(page.getByTestId("export-warnings").getByTestId("export-warning").filter({ hasText: "☕" })).toContainText(l.message);
    await page.getByRole("button", { name: l.folder }).click();
    await page.getByRole("button", { name: l.run }).click();
    const after = page.getByTestId("export-result-warnings").getByTestId("export-warning");
    await expect(after).toHaveCount(1);
    await expect(after).toContainText(l.message);
    // The list stands flush with its box, without a browser's own indent.
    const [box, item] = await Promise.all([page.getByTestId("export-result-warnings").boundingBox(), after.boundingBox()]);
    expect(item!.x - box!.x).toBeLessThan(16);
    // Said once in Problems, not twice.
    expect((await letters(page)).length).toBe(1);
  });
}

test("Ukrainian letters and signs are not reported", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: L.en.open }).click();
  await expect.poll(() => letters(page)).toEqual([]);
  await secondLine(page, "☕");
  await expect.poll(async () => (await letters(page)).length).toBe(1);
  await secondLine(page, "Її ґанок, Європа, № 5 — 10 € ♥");
  await expect.poll(() => letters(page)).toEqual([]);
});
