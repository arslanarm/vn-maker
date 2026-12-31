/** What the third artist walk stumbled over (#8w93cge4, findings of #y8vzu4hb). */
import { expect, test, type Page } from "@playwright/test";

type Lang = "en" | "ru";
async function openDemo(page: Page, locale: Lang = "en") {
  await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
  await page.goto("/");
  await page.getByRole("button", { name: locale === "ru" ? "Открыть демо-проект" : "Open demo project" }).click();
  await page.waitForFunction(() => Boolean((window as any).__VN_EDITOR_STORE__?.getState().sceneId));
}
const store = (page: Page, read: string) =>
  page.evaluate((code) => new Function("s", `return ${code}`)((window as any).__VN_EDITOR_STORE__.getState()), read);
const settled = (page: Page) => expect(page.locator('iframe[data-testid="preview-frame"]')).toHaveAttribute("data-still-settled", "1");

for (const [locale, words] of [
  ["en", { moment: "New moment", hint: "Choose which scene this goes to.", pick: "Choose a scene" }],
  ["ru", { moment: "Новый момент", hint: "Выберите, в какую сцену ведёт переход.", pick: "Выберите сцену" }],
] as const) {
  test(`${locale}: a new jump goes nowhere until its scene is chosen (15)`, async ({ page }) => {
    await openDemo(page, locale);
    await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().mutateProject((project: any) => ({
      ...project,
      scenes: { ...project.scenes, rooftop: { ...project.scenes.rooftop, steps: [{ type: "line", id: "l1", text: "First" }], exit: { type: "end" } } },
    })));
    await page.getByTestId("moment-strip").getByRole("button", { name: words.moment }).click();
    await page.getByTestId("moment-add-type-jump").click();
    await expect.poll(() => store(page, "s.snapshot.project.scenes.rooftop.steps[1].to")).toBe("");
    const target = page.locator('select[data-issue-field="to"]');
    await expect(target).toHaveClass(/unfilled/);
    await expect(target.locator("option:checked")).toHaveText(words.pick);
    await expect(page.getByTestId("jump-scene-hint")).toHaveText(words.hint);
    await expect(page.getByTestId("moment-gone-way")).toHaveText(words.pick);
    // The preview goes past it; Problems says what to do, and a click opens it.
    await settled(page);
    await expect(page.getByTestId("preview-error")).toHaveCount(0);
    await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().setTab("problems"));
    const problem = page.getByTestId("issue-main").filter({ hasText: words.hint });
    await expect(problem).toContainText(locale === "ru" ? "момент 2" : "moment 2");
    await problem.click();
    await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().setTab("scenes"));
    await expect(target).toBeVisible();
    await target.selectOption("talk");
    await expect(page.getByTestId("jump-scene-hint")).toHaveCount(0);
    await expect(target).not.toHaveClass(/unfilled/);
    await expect(page.getByTestId("moment-next-talk")).toBeVisible();
  });
}
