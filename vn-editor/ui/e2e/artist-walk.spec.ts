/** The confusing spots of the artist walk (#7auctwe3, findings of #9mxrujpa). */
import { expect, test, type Page } from "@playwright/test";

async function openDemo(page: Page, locale: "en" | "ru" = "en") {
  await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
  await page.goto("/");
  await page.getByRole("button", { name: locale === "ru" ? "Открыть демо-проект" : "Open demo project" }).click();
  await expect(page.locator(".v2-shell")).toBeVisible();
}

/** Other steps for the open scene; the other scenes stay. */
const setSteps = (page: Page, steps: unknown[]) =>
  page.evaluate((next) => {
    const { sceneId, mutateProject } = (window as any).__VN_EDITOR_STORE__.getState();
    const other = (project: any) => Object.keys(project.scenes).find((id) => id !== sceneId);
    mutateProject((project: any) => ({
      ...project,
      scenes: {
        ...project.scenes,
        [sceneId]: { ...project.scenes[sceneId], steps: JSON.parse(JSON.stringify(next).replaceAll("@self", sceneId).replaceAll("@other", other(project)!)) },
      },
    }));
  }, steps);

const steps = (page: Page) =>
  page.evaluate(() => {
    const { sceneId, snapshot } = (window as any).__VN_EDITOR_STORE__.getState();
    return snapshot.project.scenes[sceneId].steps as any[];
  });

const settled = (page: Page) => expect(page.locator('iframe[data-testid="preview-frame"]')).toHaveAttribute("data-still-settled", "1");

test("Enter, Alt+arrows and Esc work in the answers panel as its hint says (15)", async ({ page }) => {
  await openDemo(page);
  await setSteps(page, [
    { type: "line", id: "l1", text: "First" },
    { type: "choice", id: "c", options: [{ label: "One", then: "continue" }, { label: "Two", then: "continue" }] },
    { type: "line", id: "l2", text: "Last" },
  ]);
  await page.getByTestId("moment-1").click();
  const labels = async () => (await steps(page))[1].options.map((option: any) => option.label);
  const field = (index: number) => page.getByTestId(`stage-answer-input-${index}`);
  await page.locator('[data-stage-item="game.choice.0"]').focus();
  await field(0).click();
  await page.keyboard.press("Enter");
  await expect(field(1)).toBeFocused();
  await page.keyboard.type("New");
  await expect.poll(labels).toEqual(["One", "New", "Two"]);
  await page.keyboard.press("Alt+ArrowDown");
  await expect(field(2)).toBeFocused();
  await expect.poll(labels).toEqual(["One", "Two", "New"]);
  await page.keyboard.type("er");
  await expect.poll(labels).toEqual(["One", "Two", "Newer"]);
  await page.keyboard.press("Alt+ArrowUp");
  await page.keyboard.press("Alt+ArrowUp");
  await page.keyboard.press("Alt+ArrowUp");
  await expect.poll(labels).toEqual(["Newer", "One", "Two"]);
  await expect(field(0)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(field(0)).not.toBeFocused();
});
